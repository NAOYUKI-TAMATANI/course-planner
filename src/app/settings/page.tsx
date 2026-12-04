"use client";

import { useState } from "react";
import { usePlanner } from "@/components/PlannerProvider";
import CatalogImportPanel from "@/components/CatalogImportPanel";
import GraduationCelebrationPreview from "@/components/GraduationCelebrationPreview";

export default function SettingPage() {
  const {
    snapshot, isLoading, error, isSaving, actionError, setQualificationEnabled, restoreBackup,
  } = usePlanner();
  const [message, setMessage] = useState("");
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");
  const qualifications = snapshot?.qualificationSettings ?? [];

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
      <CatalogImportPanel disabled={!snapshot || isSaving || isBackingUp} />
      {/* 開発中だけ、データを変えずに演出を確認できる。 */}
      {process.env.NODE_ENV === "development" && (
        <GraduationCelebrationPreview disabled={isSaving || isBackingUp} />
      )}
    </main>
  );
}