"use client";

import { useRef, useState, type ChangeEvent } from "react";
import type { CatalogImportDocument } from "@/types/catalog-import";
import type { CatalogImportResult } from "@/types/desktop-api";
import type { CatalogImportChoice, CatalogImportContext, CatalogImportMatch } from "@/types/catalog-import-preview";
import { usePlanner } from "@/components/PlannerProvider";
import CatalogImportPreviewTable from "@/components/CatalogImportPreviewTable";
import CatalogRequirementPreview from "@/components/CatalogRequirementPreview";
import { parseCatalogImport } from "@/lib/catalog-import";
import { findCatalogImportMatches } from "@/lib/catalog-import-matches";
import { buildCatalogImportPreview } from "@/lib/catalog-import-preview";
import { getCatalogRequirementWarnings } from "@/lib/catalog-import-warnings";
import { getPlannerErrorMessage } from "@/lib/planner-action";

type LoadedCatalog = {
  fileName: string;
  bytes: Uint8Array;
  data: CatalogImportDocument;
  context: CatalogImportContext;
  matches: CatalogImportMatch[];
};

// 通信エラーを共通の形式に整え、原因を表示する。
const errorMessage = (cause: unknown): string =>
  getPlannerErrorMessage(cause, "科目情報の処理に失敗しました。");

export default function CatalogImportPanel({
  disabled = false,
}: { disabled?: boolean }) {
  const { importCatalog, isSaving } = usePlanner();
  const busy = useRef(false);
  const [loaded, setLoaded] = useState<LoadedCatalog | null>(null);
  const [choices, setChoices] = useState<CatalogImportChoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<CatalogImportResult | null>(null);

  const locked = disabled || loading || applying || isSaving;
  const preview = loaded
    ? buildCatalogImportPreview(loaded.data, loaded.context, choices) : null;
  // 選択した対応方法をもとに、卒業要件への割り当ての注意を取得する。
  const requirementWarnings = loaded && preview
    ? getCatalogRequirementWarnings(
      loaded.data,
      loaded.context,
      preview.rows,
    )
    : [];
  // 対応先がすべて確定し、エラーがなく、反映対象がある場合だけ実行を許可する。
  const canApply = Boolean(
    loaded && preview && preview.errors.length === 0
    && preview.rows.every((row) => row.status !== "pending")
    && (
      preview.rows.some((row) => row.status !== "skip")
      || loaded.data.requirementSet
    ),
  );

  // 選択したJSONを検査し、既存データと照合して確認画面に渡す。
  const selectFile = async (
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || locked || confirming || busy.current) return;

    busy.current = true;
    setLoaded(null);
    setChoices([]);
    setError("");
    setResult(null);
    setConfirming(false);
    setLoading(true);

    try {
      const api = window.coursePlanner;
      if (!api) throw new Error("デスクトップアプリで開いてください。");
      if (file.size > 5_000_000) {
        throw new Error("5MB以内のJSONファイルを指定してください。");
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new Error("UTF-8のJSONファイルを指定してください。");
      }

      const data = parseCatalogImport(text);
      const context = await api.getCatalogImportContext();
      const matches = findCatalogImportMatches(data, context);
      setLoaded({ fileName: file.name, bytes, data, context, matches });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  // 確認済みの内容をバックアップ付きで反映し、成功後に選択状態を片付ける。
  const apply = async (): Promise<void> => {
    if (!loaded || !canApply || !confirming || locked || busy.current) return;

    busy.current = true;
    setApplying(true);
    setError("");

    try {
      const response = await importCatalog({
        bytes: loaded.bytes,
        expectedRevision: loaded.context.revision,
        choices,
      });
      setResult(response);
      setLoaded(null);
      setChoices([]);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setConfirming(false);
      setApplying(false);
      busy.current = false;
    }
  };

  return (
    <section className="grades-panel backup-panel"
      aria-labelledby="catalog-import-title">
      <h2 id="catalog-import-title">科目情報の更新</h2>
      <p>JSONファイルを選択し、対応先と変更内容を確認して反映します。</p>

      <label className="catalog-import-file">
        科目情報ファイル
        <input type="file" accept=".json,application/json"
          disabled={locked || confirming}
          onChange={(event) => void selectFile(event)} />
      </label>

      {loading && <p role="status">科目情報を確認しています。</p>}
      {applying && (
        <p role="status">更新前のバックアップを作成して反映しています。</p>
      )}
      {error && <p className="backup-feedback" role="alert">{error}</p>}

      {loaded && (
        <>
          <p>
            {loaded.fileName}:{loaded.data.courses.length}科目/
            {loaded.data.admissionYear}年度入学・{loaded.data.faculty}
          </p>

          <CatalogImportPreviewTable
            data={loaded.data}
            context={loaded.context}
            matches={loaded.matches}
            choices={choices}
            onChoicesChange={setChoices}
            disabled={locked || confirming} />

          <CatalogRequirementPreview
            data={loaded.data}
            context={loaded.context} />

          {/* 選択中と反映前の確認時に、割り当てに関する注意を表示する。 */}
          {requirementWarnings.length > 0 && (
            <aside
              className="catalog-import-warning"
              role="note"
              aria-labelledby="catalog-assignment-warning-title"
            >
              <h3 id="catalog-assignment-warning-title">
                卒業要件への割り当ての確認
              </h3>
              <ul>
                {requirementWarnings.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
              <p>
                区分別に集計する場合は、卒業要件も含めて取り込み、
                対象科目を指定してください。
              </p>
            </aside>
          )}

          {confirming ? (
            <div className="catalog-import-confirm"
              aria-labelledby="catalog-confirm-title">
              <h3 id="catalog-confirm-title">反映前の確認</h3>
              <p>
                新規 {preview?.rows.filter((row) => row.status === "new").length}科目/
                変更 {preview?.rows.filter((row) => row.status === "update").length}科目/
                変更なし {preview?.rows.filter((row) => row.status === "unchanged").length}科目/
                対象外 {preview?.rows.filter((row) => row.status === "skip").length}科目
              </p>
              <p>
                {loaded.data.requirementSet
                  ? "卒業要件も更新します。上の更新前後の内訳を確認してください。"
                  : "卒業要件の変更はありません。"}
              </p>
              <p>
                更新前のデータをバックアップします。
                登録済みの履修・成績の記録は保持します。
              </p>

              <div className="backup-actions">
                <button type="button" className="backup-save-button"
                  disabled={locked} onClick={() => setConfirming(false)}>
                  戻る
                </button>
                <button type="button" className="backup-save-button"
                  disabled={locked || !canApply}
                  onClick={() => void apply()}>
                  バックアップして反映する
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="backup-save-button"
              disabled={locked || !canApply}
              onClick={() => {
                setError("");
                setConfirming(true);
              }}>
              反映内容を確認
            </button>
          )}
        </>
      )}

      {result && (
        <div className="catalog-import-result" role="status">
          <h3>科目情報を更新しました</h3>
          <p>
            反映 {result.importedCount}科目/対象外 {result.excludedCount}科目
          </p>
          {result.removedBasketCourseNames.length > 0 && (
            <p>
              カゴから外した科目：
              {result.removedBasketCourseNames.join("、")}
            </p>
          )}
          <p className="backup-feedback">
            更新前のバックアップ<br />{result.backupPath}
          </p>
        </div>
      )}

      {result?.warning && <p role="alert">{result.warning}</p>}
    </section>
  );
}