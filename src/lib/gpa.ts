import type { Grade, GpaEntry } from "../types/planners.js";

// 評価をGPA用の点数に換算する。Nは除外し、Fは0点として計算に含める。
const gradePoints: Record<Grade, number | null> = {
  S: 4,
  A: 3,
  B: 2,
  C: 1,
  N: null,
  F: 0,
};

// 単位数で重み付けした平均を求め、対象単位がなければnullを返す。
export const calculateGpa = (entries: readonly GpaEntry[]): number | null => {
  let totalPoints = 0;
  let totalUnits = 0;

  for (const entry of entries) {
    const points = gradePoints[entry.grade];

    if (points === null) {
      continue;
    }

    totalPoints += points * entry.units;
    totalUnits += entry.units;
  }

  return totalUnits === 0 ? null : totalPoints / totalUnits;
};