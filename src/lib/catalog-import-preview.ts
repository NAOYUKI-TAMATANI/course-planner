import type { CatalogImportCourse, CatalogImportDocument } from "../types/catalog-import.js";
import type {
  CatalogExistingCourse, CatalogImportChoice, CatalogImportContext, CatalogImportPreview, CatalogImportPreviewRow,
} from "../types/catalog-import-preview.js";
import { findCatalogImportMatches } from "./catalog-import-matches.ts";

const labels = {
  courseCode: "公式科目コード",
  name: "科目名",
  faculty: "学部",
  majorCategory: "大区分",
  subCategory: "小区分",
  units: "単位数",
  minimumYear: "最低年次",
  method: "授業形態",
  gradBucket: "卒業要件区分",
  active: "カタログ表示",
  offeringsConfirmed: "開講確認",
  quarters: "開講Q",
} as const;

const display = (value: unknown): string =>
  value === null ? "未設定" : value === true ? "はい"
    : value === false ? "いいえ" : String(value) || "空欄";

// 既存科目との違いを「変更前 → 変更後」の表示文にする。
const compareValues = (
  incoming: CatalogImportCourse,
  current: CatalogExistingCourse,
): string[] => {
  const before = {
    ...current,
    quarters: current.quarters.map((quarter) => `Q${quarter}`).join(", ") || "なし",
  };
  const after = {
    ...incoming,
    courseCode: incoming.courseCode ?? current.courseCode,
    quarters: incoming.quarters.map((quarter) => `Q${quarter}`).join(", ") || "なし",
  };

  return (Object.keys(labels) as (keyof typeof labels)[])
    .filter((key) => before[key] !== after[key])
    .map((key) => `${labels[key]} : ${display(before[key])} → ${display(after[key])}`);
};

// 前提科目の並び順をそろえて比較し、OR・ANDの関係を表示用の文にする。
const canonicalGroups = (groups: string[][]): string =>
  JSON.stringify(
    groups.map((group) => JSON.stringify([...group].sort())).sort(),
  );

const describeGroups = (
  groups: string[][],
  names: ReadonlyMap<string, string>,
): string =>
  groups.map((group) =>
    `(${group.map((key) => names.get(key) ?? key).join(" または ")})`,
  ).join(" かつ ") || "なし";

// 選択された対応先を検査し、各科目の反映予定とエラーをまとめる。
export const buildCatalogImportPreview = (
  data: CatalogImportDocument,
  context: CatalogImportContext,
  choices: readonly CatalogImportChoice[],
): CatalogImportPreview => {
  const matches = new Map(
    findCatalogImportMatches(data, context)
      .map((match) => [match.importKey, match]),
  );
  const incomingByKey = new Map(
    data.courses.map((course) => [course.importKey, course]),
  );
  const existingById = new Map(
    context.courses.map((course) => [course.id, course]),
  )
  const decisions = new Map<string, CatalogImportChoice>();
  const targets = new Map<string, string>();
  const selectedIds = new Map<string, string>();
  const errors: string[] = [];

  for (const choice of choices) {
    if (!incomingByKey.has(choice.importKey) || decisions.has(choice.importKey)) {
      throw new Error("対応先の指定に、存在しない科目キーまたは重複があります。");
    }
    decisions.set(choice.importKey, choice);

    if (
      choice.action !== "existing"
      && choice.action !== "new"
      && choice.action !== "skip"
    ) {
      throw new Error("対応方法が正しくありません。");
    }
    if (choice.action !== "existing" && choice.courseId !== null) {
      throw new Error("新規登録・対象外の場合、courseIdはnullにしてください。");
    }
    if (
      choice.action === "skip"
      || (choice.action === "existing" && choice.courseId === null)
    ) {
      continue;
    }

    if (choice.action === "existing") {
      if (!existingById.has(choice.courseId ?? "")) {
        throw new Error("選択した既存科目が見つかりません");
      }
      const id = choice.courseId as string;
      if (selectedIds.has(id)) {
        errors.push(`${choice.importKey}：同じ既存科目を二重に選択しています。`);
      }
      selectedIds.set(id, choice.importKey);
      targets.set(choice.importKey, JSON.stringify(["existing", id]));
    } else {
      targets.set(choice.importKey, JSON.stringify(["new", choice.importKey]));
    }

    const course = incomingByKey.get(choice.importKey)!;
    const match = matches.get(choice.importKey)!;

    if (match.kind === "code" && choice.courseId !== match.candidateIds[0]) {
      errors.push(`${course.name}：公式コードを持つ既存科目に対応付けてください。`);
    }
    if (course.faculty !== context.faculty && course.faculty !== "共通科目") {
      errors.push(`${course.name}：取込先の学部の対象外です。`);
    }
  }

  const beforeNames = new Map(
    context.courses.map((course) => [course.id, course.name]),
  );
  const afterNames = new Map(
    data.courses.map((course) => [course.importKey, course.name]),
  );

  const rows = data.courses.map((course): CatalogImportPreviewRow => {
    const choice = decisions.get(course.importKey);
    const base = {
      importKey: course.importKey,
      targetCourseId: choice?.courseId ?? null,
    };

    if (choice?.action === "skip") {
      return { ...base, status: "skip", changes: [] };
    }
    if (!targets.has(course.importKey)) {
      return { ...base, status: "pending", changes: [] };
    }

    const references = course.prerequisiteGroups.flat();
    for (const key of references) {
      if (decisions.get(key)?.action === "skip") {
        errors.push(`${course.name}の前提科目を対象外にはできません：${key}`);
      }
    }
    if (references.some((key) => !targets.has(key))) {
      return {
        ...base,
        status: "pending",
        changes: ["前提科目の対応先も確認してください。"],
      };
    }
    if (choice?.action === "new") {
      return { ...base, status: "new", changes: ["新規科目として登録"] };
    }

    const current = existingById.get(choice?.courseId ?? "")!;
    const changes = compareValues(course, current);
    const beforeGroups = current.prerequisiteGroups.map((group) =>
      group.map((id) => JSON.stringify(["existing", id])),
    );
    const afterGroups = course.prerequisiteGroups.map((group) =>
      group.map((key) => targets.get(key)!),
    );

    if (canonicalGroups(beforeGroups) !== canonicalGroups(afterGroups)) {
      changes.push(
        `前提科目：${describeGroups(current.prerequisiteGroups, beforeNames)} → ${describeGroups(course.prerequisiteGroups, afterNames)}`,
      );
    }

    return {
      ...base,
      status: changes.length > 0 ? "update" : "unchanged",
      changes,
    };
  });

  for (const rule of data.requirementSet?.rules ?? []) {
    for (const key of rule.courseKeys) {
      if (decisions.get(key)?.action === "skip") {
        errors.push(
          `卒業要件「${rule.categoryLabel}」の対象科目を除外できません：${key}`,
        );
      }
    }
  }

  return { rows, errors: [...new Set(errors)] };
};