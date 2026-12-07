"use client";

import { useState } from "react";
import { usePlanner } from "@/components/PlannerProvider";
import { gradeValues, type AcquiredEnrollment, type Grade, type FailedEnrollment, type PlannerSnapshot } from "@/types/planners";
import { calculateGpa } from "@/lib/gpa";
import GradeCorrectionDialog from "@/components/GradeCorrectionDialog";
import GraduationCelebration from "@/components/GraduationCelebration";
import type { AdvanceTermResponse } from "@/types/desktop-api";
import { isGraduationCelebrationEligible, shouldCelebrateGraduation } from "@/lib/graduation-celebration";
import AcquiredCourseHistoryDialog from "@/components/AcquiredCourseHistoryDialog";

// 各評価に対応する点数帯や認定区分を、画面表示用に定義する。
const gradeDescriptions: Record<Grade, string> = {
  S: "90-100",
  A: "80-89",
  B: "70-79",
  C: "60-69",
  N: "認定",
  F: "不可",
};

// 取得学期を表示用に整え、資格認定や取得時期未登録の場合も区別する。
const formatAcquiredTerm = (enrollment: AcquiredEnrollment): string => {
  const { sourceType, yearLevel, quarter } = enrollment;

  if (sourceType === "qualification") {
    return "認定資格";
  }

  if (yearLevel === null || quarter === null) {
    return "取得時期未登録";
  }

  return `${yearLevel}年次 Q${quarter}`;
}

// F評価を記録した学期を表示用に整え、未登録の場合はその旨を表示する。
const formatFailedTerm = (enrollment: FailedEnrollment): string => {
  const { yearLevel, quarter } = enrollment;

  if (yearLevel === null || quarter === null) {
    return "履修時期未登録";
  }

  return `${yearLevel}年次 Q${quarter}`;
}

// 成績管理画面。仮成績の入力・学期更新・取得済み科目・各種履歴を扱う。
export default function GradesPage() {
  const { snapshot, isLoading, error, isSaving, actionError, cancelEnrollment, saveDraftGrade, advanceTerm } = usePlanner();
  const [correctionTarget, setCorrectionTarget] =
    useState<AcquiredEnrollment | null>(null);
  // 学期別一覧の開閉だけを管理し、表示データは最新のものを使う。
  const [showAcquiredHistory, setShowAcquiredHistory] = useState(false);
  // 直近の学期更新結果を保持し、カゴから外れた科目などの通知に使う。
  const [termUpdateResult, setTermUpdateResult] =
    useState<AdvanceTermResponse | null>(null);
  // お祝い画面へ渡すデータと、再生ボタンの表示条件を管理する。
  const [graduationSnapshot, setGraduationSnapshot] =
    useState<PlannerSnapshot | null>(null);
  const canCelebrate =
    snapshot !== null && isGraduationCelebrationEligible(snapshot);

  const removedCourseNames = termUpdateResult?.removedCourseNames ?? [];

  // カゴから外れた科目・新たなN認定・バックアップの注意をまとめて通知する。
  const showTermUpdateNotice = (result: AdvanceTermResponse): void => {
    // 更新通知を読み終えてから、卒業演出へ進む。
    const { removedCourseNames, grantedCourseNames, backupWarning } = result;
    const messages = ["学期を更新しました。"];

    if (backupWarning) messages.push(backupWarning);

    if (removedCourseNames.length > 0) {
      const names = removedCourseNames.map((name) => "・" + name).join("\n");
      messages.push("履修カゴから外した科目\n" + names);
    }

    if (grantedCourseNames.length > 0) {
      const names = grantedCourseNames.map((name) => "・" + name).join("\n");
      messages.push("新たにN認定した科目\n" + names);
    }

    if (messages.length > 1) window.alert(messages.join("\n\n"));

  };

  // 履修中・取得済みの科目と単位数、確定済み成績のGPA・履歴を表示用にまとめる。
  const currentTerm = snapshot?.currentTerm;
  const isEnrollmentFinished = currentTerm !== undefined
    && currentTerm.closedAt !== null;
  const enrollments = snapshot?.currentEnrollments ?? [];
  const totalUnits = enrollments.reduce(
    (total, enrollment) => total + enrollment.units,
    0,
  );

  const acquiredEnrollments = snapshot?.acquiredEnrollments ?? [];
  const acquiredUnits = acquiredEnrollments.reduce(
    (total, enrollment) => total + enrollment.units,
    0,
  );
  const gpa = calculateGpa(snapshot?.gpaEntries ?? []);
  const failedEnrollments = snapshot?.failedEnrollments ?? [];
  const gradeCorrections = snapshot?.gradeCorrections ?? [];
  const qualificationRevocations = snapshot?.qualificationRevocations ?? [];

  // 仮成績の入力を確認し、ユーザーの了承後に学期更新を依頼する。
  const handleAdvanceTerm = (): void => {
    if (!snapshot || !currentTerm || isSaving || currentTerm.closedAt !== null) {
      return;
    }

    if (enrollments.some((enrollment) => enrollment.draftGrade === null)) {
      window.alert("すべての履修中科目の成績を入力してください。");
      return;
    }

    // 0科目の場合は、学期数を消費することも確認する。
    const termLabel = `${currentTerm.yearLevel}年次 / Q${currentTerm.quarter}`;
    const message = enrollments.length === 0
      ? `${termLabel}を履修0科目で終了します。\n`
      + "履修しない場合も1学期分を消費します。よろしいですか？"
      : `${termLabel}の${enrollments.length}科目の成績を確定します。よろしいですか？`;

    if (window.confirm(message)) {
      setTermUpdateResult(null);

      void advanceTerm((result, updatedSnapshot) => {
        setTermUpdateResult(result);
        showTermUpdateNotice(result);

        // 確定前後を比較し、条件を満たした今回のデータで演出を開く。
        if (shouldCelebrateGraduation(snapshot, updatedSnapshot)) {
          setGraduationSnapshot(updatedSnapshot);
        }
      });
    }
  }

  return (
    <main>
      {/* GPA・学期更新と、条件達成後の卒業演出ボタンを表示する。 */}
      <header className="grades-heading">
        <div>
          <h1>{isEnrollmentFinished ? "成績の記録" : "履修中の成績"}</h1>
        </div>
        <div className="grades-actions">
          <button
            type="button"
            className="term-update-button"
            disabled={!currentTerm || currentTerm.closedAt !== null || isSaving}
            onClick={handleAdvanceTerm}
          >
            {isEnrollmentFinished ? "在籍期間終了" : "学期を更新"}
          </button>
          {canCelebrate && (
            <button type="button" className="backup-save-button"
              disabled={isSaving}
              onClick={() => setGraduationSnapshot(snapshot)}>
              もう一度お祝いする
            </button>
          )}
          <div className="gpa-display">
            <span>GPA</span>
            <strong>{gpa === null ? "—" : gpa.toFixed(2)}</strong>
          </div>
        </div>
      </header>

      {/* 読み込み状況・エラーと、学期更新でカゴから外れた科目を表示する。 */}
      {isLoading && <p role="status">履修データを読み込んでいます。</p>}
      {error && <p role="alert">{error}</p>}
      {actionError && <p role="alert">{actionError}</p>}
      {removedCourseNames.length > 0 && (
        <p role="status">
          学期更新に伴い、{removedCourseNames.join("、")}を履修かごから外しました。
        </p>
      )}

      {/* 終了後も、取得済み科目の確認と成績訂正は利用できる。 */}
      {isEnrollmentFinished && (
        <p className="grades-empty" role="status">
          在籍期間が終了しました。
          取得済みの科目の確認や成績訂正は引き続き利用できます。
        </p>
      )}

      {/* 履修中の科目を表示し、仮成績の保存と登録解除を受け付ける。 */}
      {snapshot && !isEnrollmentFinished && (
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
              履修中の科目はありません。履修登録から科目を追加できます。
              履修しない場合も「学期を更新」からこの学期を終了できます。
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
                        void cancelEnrollment(enrollment.id, (grantedCourseNames) => {
                          if (grantedCourseNames.length > 0) {
                            const courseList = grantedCourseNames
                              .map((name) => `・${name}`)
                              .join("\n");
                            window.alert(`新たにN認定した科目\n${courseList}`);
                          }
                        });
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

      {/* 確定済みの取得科目・評価・単位を表示し、学期別一覧や成績訂正へ進める。 */}
      {snapshot && (
        <details className="grades-panel acquired-panel">
          <summary className="acquired-summary">
            <span>
              <strong>取得済み</strong>{" "}
              <span className="grades-count">
                {acquiredEnrollments.length}科目 / {acquiredUnits}単位
              </span>
            </span>
            <span className="acquired-chevron" aria-hidden="true">▼</span>
          </summary>

          <div className="acquired-description acquired-description-row">
            <p>確定した成績だけがここに表示されます。</p>
            <div className="acquired-history-action">
              <span aria-hidden="true">→</span>
              <button
                type="button"
                className="acquired-history-open-button"
                disabled={isSaving}
                onClick={() => setShowAcquiredHistory(true)}
              >
                一覧で見る
              </button>
            </div>
          </div>
          {acquiredEnrollments.length > 0 ? (
            <ul className="acquired-list">
              {acquiredEnrollments.map((enrollment) => (
                <li key={enrollment.id}>
                  <span>
                    {enrollment.courseName}
                    <small className="acquired-term">
                      {formatAcquiredTerm(enrollment)}
                    </small>
                  </span>
                  <span className="acquired-values">
                    <span className="unit-pill">{enrollment.grade}</span>
                    <span className="unit-pill acquired-units">
                      {enrollment.units}単位
                    </span>

                    {enrollment.sourceType === "course" && (
                      <button
                        type="button"
                        className="grade-correction-button"
                        disabled={isSaving}
                        onClick={() => setCorrectionTarget(enrollment)}
                      >
                        成績を訂正
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="grades-empty">まだ確定した取得科目はありません。</p>
          )}
        </details>
      )}

      {/* F評価の学期と履修回数を表示し、再履修後も過去の記録を確認できる。 */}
      {failedEnrollments.length > 0 && (
        <details className="grades-panel acquired-panel">
          <summary className="acquired-summary">
            <span>
              <strong>F評価の履歴</strong>{" "}
              <span className="grades-count">{failedEnrollments.length}件</span>
            </span>
            <span className="acquired-chevron" aria-hidden="true">▼</span>
          </summary>

          <p className="acquired-description">
            Fは取得0単位で、履修単位数はGPAの分母に含まれます。
          </p>

          <ul className="acquired-list">
            {failedEnrollments.map((enrollment) => (
              <li key={enrollment.id}>
                <span>
                  {enrollment.courseName}
                  <small className="acquired-term">
                    {formatFailedTerm(enrollment)}･第{enrollment.attemptNumber}回
                  </small>
                </span>
                <span className="acquired-values">
                  <span className="unit-pill">{enrollment.grade}</span>
                  <span className="unit-pill acquired-units">
                    {enrollment.units}単位
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* 資格認定を取り消した科目と、認定日・取消日を履歴として表示する。 */}
      {qualificationRevocations.length > 0 && (
        <details className="grades-panel acquired-panel">
          <summary className="acquired-summary">
            <span>
              <strong>認証取消履歴</strong>{" "}
              <span className="grades-count">{qualificationRevocations.length}件</span>
            </span>
            <span className="acquired-chevron" aria-hidden="true">▼</span>
          </summary>

          <ul className="acquired-list">
            {qualificationRevocations.map((entry) => (
              <li key={entry.id}>
                <div>
                  <strong>{entry.courseName}</strong>
                  <p>{entry.qualificationName}</p>
                  <p>
                    認定日 {entry.confirmedAt
                      ? new Date(entry.confirmedAt).toLocaleDateString("ja-JP")
                      : "未記録"}
                    {" / "}
                    取り消し日 {new Date(entry.revokedAt).toLocaleDateString("ja-JP")}
                  </p>
                </div>
                <span className="unit-pill">N取消</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* 成績の訂正前後の評価・理由・訂正日を表示する。 */}
      {gradeCorrections.length > 0 && (
        <details className="grades-panel acquired-panel">
          <summary className="acquired-summary">
            <span>
              <strong>成績訂正履歴</strong>{" "}
              <span className="grades-count">{gradeCorrections.length}件</span>
            </span>
            <span className="acquired-chevron" aria-hidden="true">▼</span>
          </summary>

          <ul className="acquired-list">
            {gradeCorrections.map((correction) => (
              <li key={correction.id}>
                <span>
                  {correction.courseName}
                  <small className="acquired-term">
                    {correction.yearLevel === null || correction.quarter === null
                      ? "取得時期未登録"
                      : `${correction.yearLevel}年次 Q${correction.quarter}`}
                    {"・"}
                    {new Date(correction.correctedAt).toLocaleDateString("ja-JP")}
                  </small>
                  <small className="acquired-term correction-reason">
                    訂正理由 {correction.reason}
                  </small>
                </span>
                <span className="acquired-values">
                  <span className="unit-pill">
                    {correction.previousGrade} → {correction.correctedGrade}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* 一覧には、学期更新や成績訂正後の最新データを渡す。 */}
      {showAcquiredHistory && snapshot && (
        <AcquiredCourseHistoryDialog
          snapshot={snapshot}
          onClose={() => setShowAcquiredHistory(false)}
        />
      )}

      {/* 訂正対象が選ばれたときに入力画面を開き、閉じたら選択を解除する。 */}
      {correctionTarget && (
        <GradeCorrectionDialog
          target={correctionTarget}
          onClose={() => setCorrectionTarget(null)}
        />
      )}
      {/* 開いた時点のデータで、お祝いと取得科目一覧を表示する。 */}
      {graduationSnapshot && (
        <GraduationCelebration snapshot={graduationSnapshot}
          onClose={() => setGraduationSnapshot(null)} />
      )}
    </main>
  );
}
