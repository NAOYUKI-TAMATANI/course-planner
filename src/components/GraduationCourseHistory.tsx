"use client";

import type { AcquiredEnrollment } from "@/types/planners";

type Props = {
  enrollments: readonly AcquiredEnrollment[];
  throughTermNo: number;
};

const sourceLabels = {
  course: "履修",
  qualification: "資格認定",
  transfer: "編入等の認定",
  other: "その他認定",
};

export default function GraduationCourseHistory({
  enrollments, throughTermNo,
}: Props) {
  // 卒業単位の集計と同じく、同じ科目は一度だけ数える。
  const courses = [...new Map(
    enrollments.map((course) => [course.courseId, course]),
  ).values()];
  const end = Math.max(0, Math.min(32, throughTermNo));

  // 取得0単位のQも含め、1年次Q1から順番に並べる。
  const groups = Array.from({ length: end }, (_, index) => {
    const yearLevel = Math.floor(index / 4) + 1;
    const quarter = index % 4 + 1;

    return {
      label: `${yearLevel}年次 Q${quarter}`,
      courses: courses.filter((course) =>
        course.yearLevel === yearLevel && course.quarter === quarter),
    };
  });

  // 取得時期のない認定科目などは、Qを推測せず別枠にする。
  const undated = courses.filter((course) =>
    course.yearLevel === null || course.quarter === null);

  if (undated.length > 0) {
    groups.push({ label: "認定・取得時期未登録", courses: undated });
  }

  const totalUnits = groups.reduce((sum, group) =>
    sum + group.courses.reduce((units, course) => units + course.units, 0), 0);

  return (
    <>
      <p>
        取得合計 <strong>{totalUnits}単位</strong>。
        学期を開くと取得科目を確認できます。
      </p>

      {groups.length === 0 && <p>まだ取得科目の記録はありません。</p>}

      {/* 学期一覧を2列の枠で囲む。 */}
      <div className="graduation-term-grid">
        {/* 左右それぞれの列に、同じ見出しを置く。 */}
        {["left", "right"].map((side) => (
          <div className="graduation-term-columns"
            data-side={side} key={side} aria-hidden="true">
            <span>学期</span>
            <span>取得科目</span>
            <span>取得単位</span>
          </div>
        ))}

        {/* detailsにより、クリックとキーボードの両方で開閉できる。 */}
        {groups.map((group) => (
          <details className="graduation-term" key={group.label}>
            <summary>
              <span>
                <span className="graduation-term-arrow" aria-hidden="true">▼</span>
                {group.label}
              </span>
              <span>{group.courses.length}科目</span>
              <strong>
                {group.courses.reduce((sum, course) => sum + course.units, 0)}単位
              </strong>
            </summary>

            {group.courses.length > 0 ? (
              <table className="graduation-course-table">
                <thead>
                  <tr>
                    <th scope="col">科目名</th>
                    <th scope="col">評価</th>
                    <th scope="col">単位</th>
                  </tr>
                </thead>
                <tbody>
                  {group.courses.map((course) => (
                    <tr key={course.courseId}>
                      <td>
                        {course.courseName}
                        {/* 資格認定などの区分だけ表示する。 */}
                        {course.sourceType !== "course" && (
                          <small>{sourceLabels[course.sourceType]}</small>
                        )}
                      </td>
                      <td>{course.grade}</td>
                      <td>{course.units}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="graduation-term-empty">
                この学期の取得科目はありません。
              </p>
            )}
          </details>
        ))}
      </div>
    </>
  );
}