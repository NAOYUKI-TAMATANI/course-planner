"use client";

import { useState } from "react";
import { usePlanner } from "@/components/PlannerProvider";

export default function SettingPage() {
  const {
    snapshot, isLoading, error, isSaving, actionError, setQualificationEnabled,
  } = usePlanner();
  const [message, setMessage] = useState("");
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
    </main>
  );
}