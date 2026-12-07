import type { PlannerSnapshot } from "../types/planners.js";

// 学期更新後は次のQへ進むため、最後に確定した学期番号を求める。
export const getLastConfirmedTermNo = (snapshot: PlannerSnapshot): number =>
  snapshot.currentTerm.termNo - (snapshot.currentTerm.closedAt === null ? 1 : 0);

// 4年次Q4の確定後、合計単位・全区分の必要単位・必修科目の取得を確認する。
export const isGraduationCelebrationEligible = (
  snapshot: PlannerSnapshot,
): boolean => {
  const { requirements, requirementCourses, requirementSet } =
    snapshot.graduationRequirements;
  const { totalEarnedUnits, earnedUnitsByRequirementId } =
    snapshot.graduationProgress;

  if (
    getLastConfirmedTermNo(snapshot) < 16
    || totalEarnedUnits < requirementSet.totalUnits
  ) {
    return false;
  }

  const acquiredCourseIds = new Set(
    snapshot.acquiredEnrollments.map((enrollment) => enrollment.courseId),
  );

  // 非表示の分野別要件も確認する。自由選択と合計は既存集計と同じく総単位を使う。
  return requirements.every((rule) => {
    const earned = rule.kind === "total" || rule.kind === "free"
      ? totalEarnedUnits
      : (earnedUnitsByRequirementId[rule.id] ?? 0);
    const hasAllCoreCourses = rule.kind !== "core"
      || requirementCourses
        .filter((course) => course.requirementId === rule.id)
        .every((course) => acquiredCourseIds.has(course.courseId));

    return earned >= rule.requiredUnits && hasAllCoreCourses;
  });
};

// 学期確定によって初めて条件を満たしたときだけ、自動再生する。
export const shouldCelebrateGraduation = (
  previous: PlannerSnapshot,
  updated: PlannerSnapshot,
): boolean =>
  getLastConfirmedTermNo(updated) > getLastConfirmedTermNo(previous)
  && !isGraduationCelebrationEligible(previous)
  && isGraduationCelebrationEligible(updated);