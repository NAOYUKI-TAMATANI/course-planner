"use client";

import { useState } from "react";
import { usePlanner } from "@/components/PlannerProvider";
import CatalogImportPanel from "@/components/CatalogImportPanel";
import GraduationCelebrationPreview from "@/components/GraduationCelebrationPreview";

// 設定画面。資格認定・バックアップ・科目情報更新の操作をまとめる。
export default function SettingPage() {
  const {
    snapshot, isLoading, error, isSaving, actionError, setQualificationEnabled, restoreBackup,
  } = usePlanner();
  // 資格認定とバックアップの処理状況・結果・エラーを画面内に保持する。
  const [message, setMessage] = useState("");
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");
  const qualifications = snapshot?.qualificationSettings ?? [];

  // 資格認定のON/OFFを保存し、N認定・取消・カゴ整理の結果を表示する。
  const changeQualification = (sourceId: string, enabled: boolean) => {
    setMessage("");

    void setQualificationEnabled(sourceId, enabled, (result) => {
      if (Array.isArray(result)) {
        setMessage(result.length > 0
          ? `新たにN認定しました。\n${result.join("、")}`
          : "資格認定をONにしました。");
        return;
      }
      const lines = ["資格認定をoffにしました。"];

      if (result.revokedCourseNames.length > 0) {
        lines.push(`認定を取り消した科目：${result.revokedCourseNames.join("、")}`);
      }

      if (result.removedBasketCourseNames.length > 0) {
        lines.push(`かごから外した科目：${result.removedBasketCourseNames.join("、")}`);
      }

      setMessage(lines.join("\n"));
    });
  };

  // Electronへバックアップ保存を依頼し、保存先・キャンセル・エラーを表示する。
  const saveBackup = async (): Promise<void> => {
    const api = window.coursePlanner;
    if (!api || isBackingUp) {
      return;
    }

    setIsBackingUp(true);
    setBackupMessage("");
    setBackupError("");

    try {
      const filePath = await api.saveBackup();

      if (filePath === null) {
        setBackupMessage("保存をキャンセルしました。");
        return;
      }

      setBackupMessage(`バックアップを保存しました。\n${filePath}`);
    } catch (error) {
      console.error("バックアップの保存に失敗しました。", error);
      setBackupError(
        "バックアップを保存できませんでした。別の保存先を選び、もう一度お試しください。",
      );
    } finally {
      setIsBackingUp(false);
    }
  };

  // 復元を依頼し、復元後の学期・復元前の退避先・カゴ整理の結果を表示する。
  const restoreFromBackup = async (): Promise<void> => {
    if (isSaving || isBackingUp) {
      return;
    }

    setMessage("");
    setBackupMessage("復元の準備中…");
    setBackupError("");

    try {
      const result = await restoreBackup();
      if (result === null) {
        setBackupMessage("復元をキャンセルしました。");
        return;
      }

      const { yearLevel, quarter } = result.snapshot.currentTerm;
      const lines = [
        `バックアップから復元しました。現在の学期は ${yearLevel}年次 / Q${quarter}です。`,
        `復元前の退避先\n${result.backupPath}`,
      ];

      if (result.removedBasketCourseNames.length > 0) {
        lines.push(`かごから外した科目\n${result.removedBasketCourseNames.join("、")}`);
      }

      setBackupMessage(lines.join("\n\n"));
      setBackupError(result.warning ?? "");
    } catch (cause) {
      console.error("バックアップの復元に失敗しました。", cause);
      setBackupMessage("");
      // エラー文の先頭に付くElectronの定型文を取り除き、本文を表示する。
      setBackupError(
        cause instanceof Error
          ? cause.message.replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            "",
          )
          : "バックアップを復元できませんでした。",
      );
    }
  };

  return (
    <main>
      <h1>設定</h1>
      {/* 資格ごとの免除対象科目と、認定を切り替えるスイッチを表示する。 */}
      <section className="grades-panel" aria-labelledby="qualification-title">
        <h2 id="qualification-title">資格による科目免除</h2>
        {isLoading && <p role="status">資格設定を読み込んでいます。</p>}
        {error && <p role="alert">{error}</p>}
        {actionError && <p role="alert">{actionError}</p>}

        {qualifications.map((qualification) => (
          <label className="qualification-toggle" key={qualification.id}>
            <span>
              <strong>{qualification.name}</strong>
              <small>
                {qualification.courses
                  .map((course) => `${course.courseName} (${course.units}単位)`)
                  .join("、")}
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label={qualification.name}
              checked={qualification.enabled}
              disabled={isSaving}
              onChange={(event) =>
                changeQualification(qualification.id, event.currentTarget.checked)
              }
            />
          </label>
        ))}

        <p className="qualification-message" role="status">
          {isSaving ? "保存中…" : message}
        </p>
      </section>

      {/* バックアップの保存・復元ボタンと、実行結果やエラーを表示する。 */}
      <section className="grades-panel backup-panel" aria-labelledby="backup-title">
        <h2 id="backup-title">バックアップ</h2>
        <div className="backup-actions">
          <button
            type="button"
            className="backup-save-button"
            disabled={!snapshot || isSaving || isBackingUp}
            onClick={() => void saveBackup()}
          >
            {isBackingUp ? "保存中…" : "バックアップを保存"}
          </button>
          <button
            type="button"
            className="backup-save-button"
            disabled={!snapshot || isSaving || isBackingUp}
            onClick={() => void restoreFromBackup()}
          >
            バックアップから復元
          </button>
        </div>
        <p className="backup-feedback" role="status">{backupMessage}</p>
        {backupError && <p className="backup-feedback" role="alert">{backupError}</p>}
      </section>
      {/* 科目情報ファイルの確認・対応付け・反映を行うパネルを表示する。 */}
      <CatalogImportPanel disabled={!snapshot || isSaving || isBackingUp} />
      {/* 開発中だけ、データを変えずに演出を確認できる。 */}
      {process.env.NODE_ENV === "development" && (
        <GraduationCelebrationPreview disabled={isSaving || isBackingUp} />
      )}
    </main>
  );
}