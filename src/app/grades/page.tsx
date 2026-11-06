"use client";

import { usePlanner } from "@/components/PlannerProvider";
import { gradeValues, type Grade } from "@/types/planners";

const gradeDescriptions: Record<Grade, string> = {
  S: "90-100",
  A: "80-89",
  B: "70-79",
  C: "60-69",
  N: "認定",
  F: "不可",
};

export default function GradesPage() {
  const { snapshot, isLoading, error, isSaving, actionError, cancelEnrollment, saveDraftGrade, advanceTerm } = usePlanner();
  const currentTerm = snapshot?.currentTerm;
  const enrollments = snapshot?.currentEnrollments ?? [];
  const totalUnits = enrollments.reduce(
    (total, enrollment) => total + enrollment.units,
    0,
  );

  const handleAdvanceTerm = (): void => {
    if (!currentTerm || isSaving || currentTerm.closedAt !== null) {
      return;
    }

    if (enrollments.length === 0) {
      window.alert("履修中の科目がないため、学期を更新できません。");
      return;
    }

    if (enrollments.some((enrollment) => enrollment.draftGrade === null)) {
      window.alert("すべての履修中科目の成績を入力してください。");
      return;
    }

    const message =
      `${currentTerm.yearLevel}年次 / Q${currentTerm.quarter}の` +
      `${enrollments.length}科目の成績を確定します。よろしいですか？`;

    if (window.confirm(message)) {
      void advanceTerm();
    }
  };

  return (
    <main>
      <header className="grades-heading">
        <div>
          <div className="grades-eyebrow">成績管理</div>
          <h1>履修中の成績</h1>
        </div>
        <button
          type="button"
          className="term-update-button"
          disabled={!currentTerm || currentTerm.closedAt !== null || isSaving}
          onClick={handleAdvanceTerm}
        >
          学期を更新
        </button>
      </header>

      {isLoading && <p role="status">履修データを読み込んでいます。</p>}
      {error && <p role="alert">{error}</p>}
      {actionError && <p role="alert">{actionError}</p>}

      {snapshot && (
        <section className="grades-panel" aria-labelledby="enrolled-title">
          <div className="grades-panel-heading">
            <div>
              <h2 id="enrolled-title">
                履修中（現在進行中）{" "}
                <span className="grades-count">
                  {enrollments.length}科目 / {totalUnits}単位
                </span>
              </h2>
              <p>
                {gradeValues
                  .map((grade) => `${grade}=${gradeDescriptions[grade]}`)
                  .join(" ")}
              </p>
            </div>
            <span>仮入力は学期更新まで保存</span>
          </div>

          {enrollments.length === 0 ? (
            <p className="grades-empty">
              履修中の科目はありません。履修登録から科目を追加してください。
            </p>
          ) : (
            <div className="course-grid">
              {enrollments.map((enrollment) => (
                <article className="course-card grade-card" key={enrollment.id}>
                  <div className="course-title-row">
                    <h3>{enrollment.courseName}</h3>
                    <span>{enrollment.units}単位</span>
                  </div>
                  <div className="grade-label-row">
                    <strong>成績評価を選択</strong>
                    {enrollment.draftGrade && (
                      <span className="draft-badge">
                        仮入力：{enrollment.draftGrade} (未確定)
                      </span>
                    )}
                  </div>
                  <div
                    className="grade-options"
                    role="group"
                    aria-label={`${enrollment.courseName}の成績評価`}
                  >
                    {gradeValues.map((grade) => (
                      <button
                        key={grade}
                        type="button"
                        className="grade-option"
                        data-grade={grade}
                        aria-pressed={enrollment.draftGrade === grade}
                        disabled={isSaving}
                        onClick={() => void saveDraftGrade(enrollment.id, grade)}
                      >
                        <strong>{grade}</strong>
                        <small>{gradeDescriptions[grade]}</small>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="grade-cancel-button"
                    disabled={isSaving}
                    onClick={() => {
                      if (window.confirm(`${enrollment.courseName}を履修中から外しますか？`)) {
                        void cancelEnrollment(enrollment.id);
                      }
                    }}
                  >
                    登録解除
                  </button>


                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
