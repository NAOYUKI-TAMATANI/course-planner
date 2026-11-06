"use client";

import { usePlanner } from "@/components/PlannerProvider";

export default function GradesPage() {
  const { snapshot, isLoading, error, isSaving, actionError, cancelEnrollment } = usePlanner();
  const enrollments = snapshot?.currentEnrollments ?? [];
  const totalUnits = enrollments.reduce(
    (total, enrollment) => total + enrollment.units,
    0,
  );

  return (
    <main>
      <header className="grades-heading">
        <div className="grades-eyebrow">成績管理</div>
        <h1>履修中の成績</h1>
        <p>現在の学期に登録した科目を確認します。</p>
      </header>

      {isLoading && <p role="status">履修データを読み込んでいます。</p>}
      {error && <p role="alert">{error}</p>}
      {actionError && <p role="alert">{actionError}</p>}

      {snapshot && (
        <section className="grades-panel" aria-labelledby="enrolled-title">
          <h2 id="enrolled-title">
            履修中（現在進行中）{" "}
            <span className="grades-count">
              {enrollments.length}科目 / {totalUnits}単位
            </span>
          </h2>

          {enrollments.length === 0 ? (
            <p className="grades-empty">
              利府宇宙の科目はありません。履修登録から科目を追加してください。
            </p>
          ) : (
            <div className="course-grid">
              {enrollments.map((enrollment) => (
                <article className="course-card grade-card" key={enrollment.id}>
                  <div className="course-title-row">
                    <h3>{enrollment.courseName}</h3>
                    <span>{enrollment.units}単位</span>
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
