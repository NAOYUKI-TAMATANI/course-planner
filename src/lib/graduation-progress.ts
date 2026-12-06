import type { AcquiredEnrollment, GraduationProgress, GraduationRequirements } from "../types/planners.js";

// 取得済み科目から、総取得単位と卒業要件ごとの取得単位を集計する。
export const calculateGraduationProgress = (
  graduation: GraduationRequirements,
  acquiredEnrollments: readonly AcquiredEnrollment[],
): GraduationProgress => {
  // 同じ科目が複数回含まれても、単位を一度だけ数える。
  const unitsByCourseId = new Map<string, number>();

  for (const enrollment of acquiredEnrollments) {
    unitsByCourseId.set(enrollment.courseId, enrollment.units);
  }

  let totalEarnedUnits = 0;
  for (const units of unitsByCourseId.values()) {
    totalEarnedUnits += units;
  }

  const unitsByRequirementId = new Map<string, number>();

  for (const { requirementId, courseId } of graduation.requirementCourses) {
    const courseUnits = unitsByCourseId.get(courseId) ?? 0;
    const earnedUnits = unitsByRequirementId.get(requirementId) ?? 0;
    unitsByRequirementId.set(requirementId, earnedUnits + courseUnits);
  }

  // 自由選択（参考表示）と合計は総取得単位を使い、他の区分は対象科目分を使う。
  const earnedUnitsByRequirementId = Object.fromEntries(
    graduation.requirements.map((requirement) => [
      requirement.id,
      requirement.kind === "free" || requirement.kind === "total"
        ? totalEarnedUnits
        : (unitsByRequirementId.get(requirement.id) ?? 0),
    ]),
  );

  return { totalEarnedUnits, earnedUnitsByRequirementId };
}