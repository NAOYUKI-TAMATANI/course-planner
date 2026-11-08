import type { Grade, GpaEntry } from "../types/planners.js";

const gradePoints: Record<Grade, number | null> = {
  S: 4,
  A: 3,
  B: 2,
  C: 1,
  N: null,
  F: 0,
};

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