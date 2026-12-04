import type { PlannerSnapshot } from "../types/planners.js";

// 学期更新後は次のQへ進むため、最後に確定した学期番号を求める。
export const getLastConfirmedTermNo = (snapshot: PlannerSnapshot): number =>
  snapshot.currentTerm.termNo - (snapshot.currentTerm.closedAt === null ? 1 : 0);

// 第16学期が4年次Q4。単位数は、既存の確定済み集計を使う。
export const isGraduationCelebrationEligible = (
  snapshot: PlannerSnapshot,
): boolean =>
  getLastConfirmedTermNo(snapshot) >= 16
  && snapshot.graduationProgress.totalEarnedUnits
  >= snapshot.graduationRequirements.requirementSet.totalUnits;

  // 学期確定によって初めて条件を満たしたときだけ、自動再生する。
  export const shouldCelebrateGraduation = (
    previous: PlannerSnapshot,
    updated: PlannerSnapshot,
  ): boolean =>
    getLastConfirmedTermNo(updated) > getLastConfirmedTermNo(previous)
    && !isGraduationCelebrationEligible(previous)
    && isGraduationCelebrationEligible(updated);