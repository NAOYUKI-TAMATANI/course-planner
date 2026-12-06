"use client";

import { useState } from "react";
import type { CatalogImportCourse, CatalogImportDocument } from "@/types/catalog-import";
import type {
  CatalogExistingCourse, CatalogImportChoice, CatalogImportContext, CatalogImportMatch
} from "@/types/catalog-import-preview";
import { buildCatalogImportPreview } from "@/lib/catalog-import-preview";

type Props = {
  data: CatalogImportDocument;
  context: CatalogImportContext;
  matches: CatalogImportMatch[];
  choices: CatalogImportChoice[];
  onChoicesChange: (choices: CatalogImportChoice[]) => void;
  disabled?: boolean;
};

const statusLabels = {
  pending: "確認待ち",
  new: "新規登録",
  update: "変更あり",
  unchanged: "変更なし",
  skip: "対象外",
};

const courseLabel = (course: CatalogExistingCourse): string =>
  `${course.name} (${course.units}単位/${course.courseCode ?? course.id}/${course.faculty}${course.active ? "" : "/非表示"})`;

export default function CatalogImportPreviewTable({
  data, context, matches, choices, onChoicesChange, disabled = false,
}: Props) {
  const [texts, setTexts] = useState<Map<string, string>>(() => new Map());
  const byId = new Map(context.courses.map((course) => [course.id, course]));
  const byLabel = new Map(
    context.courses.map((course) => [courseLabel(course), course.id]),
  );
  const decisions = new Map(choices.map((choice) => [choice.importKey, choice]));
  const preview = buildCatalogImportPreview(data, context, choices);

  // 対応方法を切り替え、既存科目への対応では候補が1件なら自動選択する。
  const changeAction = (
    course: CatalogImportCourse,
    value: string,
    match: CatalogImportMatch,
  ) => {
    const remaining = choices.filter(
      (choice) => choice.importKey !== course.importKey,
    );

    if (value !== "existing" && value !== "new" && value !== "skip") {
      onChoicesChange(remaining);
      setTexts((previous) => {
        const next = new Map(previous);
        next.delete(course.importKey);
        return next;
      });
      return;
    }

    const target = value === "existing" && match.candidateIds.length === 1
      ? byId.get(match.candidateIds[0]) : undefined;

    onChoicesChange([...remaining, {
      importKey: course.importKey,
      action: value,
      courseId: target?.id ?? null,
    }]);
    setTexts((previous) => new Map(previous).set(
      course.importKey,
      target ? courseLabel(target) : course.name,
    ));
  };

  // 入力が候補の表示名と一致した場合だけ、対応先の科目IDを確定する。
  const changeExisting = (key: string, text: string) => {
    setTexts((previous) => new Map(previous).set(key, text));
    onChoicesChange([
      ...choices.filter((choice) => choice.importKey !== key),
      { importKey: key, action: "existing", courseId: byLabel.get(text) ?? null },
    ]);
  };

  // 対応方法が未選択で、候補が1件だけの科目をまとめて選択する。
  const adoptCandidates = () => {
    const additions: CatalogImportChoice[] = matches
      .filter((match) =>
        match.candidateIds.length === 1 && !decisions.has(match.importKey),
      )
      .map((match) => ({
        importKey: match.importKey,
        action: "existing",
        courseId: match.candidateIds[0],
      }));

    onChoicesChange([...choices, ...additions]);
  };

  return (
    <>
      <button type="button" className="backup-save-button" disabled={disabled} onClick={adoptCandidates}>
        一意の対応候補をまとめて選択
      </button>

      <p>
        {Object.entries(statusLabels).map(([status, label]) => (
          <span key={status}>
            {label} {preview.rows.filter((row) => row.status === status).length}件
          </span>
        ))}
      </p>

      {preview.errors.length > 0 && (
        <ul role="alert">
          {preview.errors.map((message) => <li key={message}>{message}</li>)}
        </ul>
      )}

      {data.requirementSet && (
        <p>
          卒業要件：{context.snapshot.graduationRequirements.requirementSet.name}
          → {data.requirementSet.name}（必要{data.requirementSet.totalUnits}単位）
        </p>
      )}

      <datalist id="catalog-existing-courses">
        {context.courses.map((course) => (
          <option key={course.id} value={courseLabel(course)} />
        ))}
      </datalist>

      <div className="catalog-import-scroll"
        role="region" aria-label="科目の変更内容" tabIndex={0}>
        <table className="catalog-import-table">
          <thead>
            <tr>
              <th scope="col">取込科目</th>
              <th scope="col">対応方法</th>
              <th scope="col">変更内容</th>
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row, index) => {
              const course = data.courses[index];
              const match = matches[index];
              const choice = decisions.get(course.importKey);
              const target = byId.get(choice?.courseId ?? "");

              return (
                <tr key={course.importKey}>
                  <td>
                    {course.name}
                    <small>
                      {course.units}単位/{course.courseCode ?? "公式コード未設定"}
                    </small>
                  </td>
                  <td>
                    <select aria-label={`${course.name}の対応方法`}
                      disabled={disabled} value={choice?.action ?? ""}
                      onChange={(event) =>
                        changeAction(course, event.target.value, match)}>
                      <option value="">対応方法を選択</option>
                      <option value="existing">既存科目に対応付ける</option>
                      <option value="new">新規科目として登録</option>
                      <option value="skip">対象外にする</option>
                    </select>

                    {choice?.action === "existing" && (
                      <input list="catalog-existing-courses"
                        disabled={disabled}
                        aria-label={`${course.name}の対応先`}
                        placeholder="既存科目を検索して候補から選択"
                        value={texts.get(course.importKey)
                          ?? (target ? courseLabel(target) : "")}
                        onChange={(event) =>
                          changeExisting(course.importKey, event.target.value)} />
                    )}
                  </td>
                  <td>
                    <strong>{statusLabels[row.status]}</strong>
                    {row.changes.map((change) => <div key={change}>{change}</div>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}