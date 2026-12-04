import assert from "node:assert/strict";
import test from "node:test";
import {
  getLastConfirmedTermNo, isGraduationCelebrationEligible, shouldCelebrateGraduation
} from "../dist-electron/src/lib/graduation-celebration.js";
import { readPlannerSnapshot } from "../dist-electron/electron/planner-repository.js";
import { createTestDatabase } from "./helpers/database.mjs";

// 一時DBを元に、判定に必要な値だけを変えたテストデータを作る。
const setup = (t) => {
  createTestDatabase(t);
  const base = readPlannerSnapshot();

  return (termNo, units, closed = false, requiredUnits = 124) => ({
    ...base,
    currentTerm: {
      ...base.currentTerm,
      termNo,
      yearLevel: Math.floor((termNo - 1) / 4) + 1,
      quarter: (termNo - 1) % 4 + 1,
      closedAt: closed ? "2030-12-31" : null,
    },
    graduationProgress: {
      ...base.graduationProgress,
      totalEarnedUnits: units,
    },
    graduationRequirements: {
      ...base.graduationRequirements,
      requirementSet: {
        ...base.graduationRequirements.requirementSet,
        totalUnits: requiredUnits,
      },
    },
  });
};

test("4年次Q4確定前は再生せず、確定後は124単位以上で対象になる", (t) => {
  const state = setup(t);

  assert.equal(getLastConfirmedTermNo(state(16, 124)), 15);
  assert.equal(isGraduationCelebrationEligible(state(16, 124)), false);
  assert.equal(getLastConfirmedTermNo(state(17, 124)), 16);
  assert.equal(isGraduationCelebrationEligible(state(17, 123)), false);
  assert.equal(isGraduationCelebrationEligible(state(17, 124)), true);
  assert.equal(isGraduationCelebrationEligible(state(17, 125)), true);
  assert.equal(isGraduationCelebrationEligible(state(18, 124)), true);
  assert.equal(getLastConfirmedTermNo(state(32, 124, true)), 32);
  assert.equal(isGraduationCelebrationEligible(state(32, 124, true)), true);
});

test("条件を満たした学期確定で一度再生し、達成済みや再表示では再生しない", (t) => {
  const state = setup(t);

  assert.equal(shouldCelebrateGraduation(state(16, 123), state(17, 124)), true);
  assert.equal(shouldCelebrateGraduation(state(16, 124), state(17, 124)), true);
  assert.equal(shouldCelebrateGraduation(state(15, 123), state(16, 124)), false);
  assert.equal(shouldCelebrateGraduation(state(17, 123), state(18, 124)), true);
  assert.equal(shouldCelebrateGraduation(state(17, 124), state(18, 125)), false);
  assert.equal(shouldCelebrateGraduation(state(17, 124), state(17, 124)), false);
  assert.equal(shouldCelebrateGraduation(state(17, 123), state(17, 124)), false);
});

test("必要単位数を更新した場合は、その設定値で判定する", (t) => {
  const state = setup(t);

  assert.equal(isGraduationCelebrationEligible(state(17, 124, false, 130)), false);
  assert.equal(isGraduationCelebrationEligible(state(17, 130, false, 130)), true);
});