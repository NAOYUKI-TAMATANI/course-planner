import { Fragment, useState } from "react";
import type { AcquiredEnrollment, GraduationProgress, GraduationRequirements } from "@/types/planners";

type GraduationProgressPanelProps = {
  graduation: GraduationRequirements;
  progress: GraduationProgress;
  acquiredEnrollments: readonly AcquiredEnrollment[];
};

type ProgressBarProps = {
  earned: number;
  required: number;
};

// 必要単位に対する取得割合を、最大100%のバーで表示する。
const ProgressBar = ({ earned, required }: ProgressBarProps) => {
  const percentage = Math.min(100, (earned / required) * 100);

  return (
    <div className="requirement-progress" aria-hidden="true">
      <span style={{ width: `${percentage}%` }}></span>
    </div>
  );
}

// 卒業要件の区分別進捗と、開閉できる必修科目一覧を表示する。
export default function GraduationProgressPanel({
  graduation,
  progress,
  acquiredEnrollments,
}: GraduationProgressPanelProps) {
  const [openCoreRequirementId, setOpenCoreRequirementId] =
    useState<string | null>(null);

  const acquiredCourseIds = new Set(
    acquiredEnrollments.map((enrollment) => enrollment.courseId),
  );

  const { requirementSet, requirements } = graduation;
  const { totalEarnedUnits, earnedUnitsByRequirementId } = progress;
  // 表に独立した行を表示する区分だけを抽出する。
  const rows = requirements.filter((rule) => rule.displayRow === 1);

  return (
    <section className="requirements-section" aria-labelledby="requirements-title">
      <div className="requirements-heading">
        <h2 id="requirements-title">
          卒業要件進捗{requirementSet.provisional === 1 ? "（暫定）" : ""}
        </h2>
        <div className="requirements-total">
          <span>取得 {totalEarnedUnits} / {requirementSet.totalUnits} 単位</span>
          <ProgressBar earned={totalEarnedUnits} required={requirementSet.totalUnits} />
        </div>
      </div>

      <div className="requirements-table-wrap">
        <table className="requirements-table">
          <thead>
            <tr>
              <th scope="col">No</th>
              <th scope="col">大区分</th>
              <th scope="col">中区分</th>
              <th scope="col">区分</th>
              <th scope="col">必要</th>
              <th scope="col">取得</th>
              <th scope="col">進捗</th>
              <th scope="col">備考</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const earned = earnedUnitsByRequirementId[row.id] ?? 0;
              const fields = requirements.filter(
                (rule) => rule.kind === "field" && rule.parentId === row.id,
              );
              const badgeClass =
                row.badge === "必修"
                  ? "mandatory"
                  : row.badge === "選択必修"
                    ? "select-required"
                    : "";

              const coreCourses = row.kind === "core"
                ? graduation.requirementCourses.filter(
                  (course) => course.requirementId === row.id,
                )
                : [];
              const coreAcquiredCount = coreCourses.filter(
                (course) => acquiredCourseIds.has(course.courseId),
              ).length;
              const coreListId = `core-courses-${row.id}`;
              const isCoreListOpen = openCoreRequirementId === row.id;
              const coreListTitle =
                `必修${coreCourses.length}一覧 (${coreAcquiredCount}/${coreCourses.length})`;

              return (
                <Fragment key={row.id}>
                  <tr>
                    <td>{index + 1}</td>
                    <td>{row.majorLabel}</td>
                    <td>{row.categoryLabel}</td>
                    <td>
                      <span className={`requirement-badge ${badgeClass}`}>{row.badge}</span>
                    </td>
                    <td>{row.requiredUnits}</td>
                    <td>{earned}</td>
                    <td><ProgressBar earned={earned} required={row.requiredUnits} /></td>
                    <td>
                      {coreCourses.length > 0 ? (
                        <>
                          <span>{coreListTitle}</span>
                          <button
                            className="core-list-toggle"
                            type="button"
                            aria-expanded={isCoreListOpen}
                            aria-controls={coreListId}
                            onClick={() => setOpenCoreRequirementId(
                              (current) => current === row.id ? null : row.id,
                            )}
                          >
                            {isCoreListOpen ? "一覧を閉じる ▲" : "一覧を表示 ▼"}
                          </button>
                        </>
                      ) : row.note}
                      {row.kind === "free" && <div>取得欄は総単位の参考表示</div>}
                      {fields.length > 0 && (
                        <div className="major-subprogress">
                          {fields.map((field) => (
                            <span key={field.id}>
                              {field.note || field.categoryLabel} {" "}
                              {earnedUnitsByRequirementId[field.id] ?? 0}/{field.requiredUnits}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                  {coreCourses.length > 0 && (
                    <tr hidden={!isCoreListOpen}>
                      <td colSpan={8} className="core-list-cell">
                        <div id={coreListId} className="core-list-panel">
                          <strong>{coreListTitle}</strong>
                          <ul className="core-course-chips">
                            {coreCourses.map((course) => {
                              const isAcquired = acquiredCourseIds.has(course.courseId);

                              return (
                                <li
                                  key={course.courseId}
                                  className={isAcquired ? "core-acquired" : undefined}
                                >
                                  {course.courseName}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>合計</td>
              <td>{requirementSet.totalUnits}</td>
              <td>{totalEarnedUnits}</td>
              <td colSpan={2}>
                <ProgressBar earned={totalEarnedUnits} required={requirementSet.totalUnits} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}