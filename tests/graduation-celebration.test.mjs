import assert from "node:assert/strict";
import test from "node:test";
import {
  getLastConfirmedTermNo, isGraduationCelebrationEligible, shouldCelebrateGraduation
} from "../dist-electron/src/lib/graduation-celebration.js";
import { readPlannerSnapshot } from "../dist-electron/electron/planner-repository.js";
import { createTestDatabase } from "./helpers/database.mjs";

// 各区分と必修科目を満たした状態を基本に、判定する値だけを変える。
const setup = (t) => {
  createTestDatabase(t);
  const base = readPlannerSnapshot();

  // 必修科目を取得済みにしたテストデータを作る。
  const coreRequirementIds = new Set(
    base.graduationRequirements.requirements
      .filter((rule) => rule.kind === "core")
      .map((rule) => rule.id),
  );
  const coreCourseIds = new Set(
    base.graduationRequirements.requirementCourses
      .filter((course) => coreRequirementIds.has(course.requirementId))
      .map((course) => course.courseId),
  );
  const acquiredCoreCourses = base.catalog
    .filter((course) => coreCourseIds.has(course.id))
    .map((course, index) => ({
      id: index + 1,
      courseId: course.id,
      courseName: course.name,
      units: course.units,
      grade: "A",
      sourceType: "course",
      yearLevel: 4,
      quarter: 4,
    }));

  // 学期・合計単位を指定し、各区分は必要単位を満たした状態にする。
  return (termNo, units, closed = false, requiredUnits = 124) => ({
    ...base,
    currentTerm: {
      ...base.currentTerm,
      termNo,
      yearLevel: Math.floor((termNo - 1) / 4) + 1,
      quarter: (termNo - 1) % 4 + 1,
      closedAt: closed ? "2030-12-31" : null,
    },
    acquiredEnrollments: acquiredCoreCourses,
    graduationProgress: {
      ...base.graduationProgress,
      totalEarnedUnits: units,
      earnedUnitsByRequirementId: Object.fromEntries(
        base.graduationRequirements.requirements.map((rule) => [
          rule.id,
          rule.kind === "total" || rule.kind === "free"
            ? units
            : rule.requiredUnits,
        ]),
      ),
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

test("合計が足りていても、各区分の必要単位が不足していれば対象外になる", (t) => {
  const state = setup(t);
  const complete = state(17, 124);
  assert.equal(isGraduationCelebrationEligible(complete), true);

  for (const rule of complete.graduationRequirements.requirements.filter(
    (rule) => rule.kind === "category" || rule.kind === "core",
  )) {
    const insufficient = state(17, 124);
    insufficient.graduationProgress.earnedUnitsByRequirementId[rule.id] =
      rule.requiredUnits - 1;
    assert.equal(isGraduationCelebrationEligible(insufficient), false, rule.ruleKey);

    delete insufficient.graduationProgress.earnedUnitsByRequirementId[rule.id];
    assert.equal(isGraduationCelebrationEligible(insufficient), false, rule.ruleKey);
  }
});

test("専門の合計単位が足りても、分野別の最低単位が不足していれば対象外になる", (t) => {
  const state = setup(t);
  const complete = state(17, 124);
  const fields = complete.graduationRequirements.requirements.filter(
    (rule) => rule.kind === "field",
  );
  assert.equal(fields.length, 4);

  for (const field of fields) {
    const insufficient = state(17, 124);
    insufficient.graduationProgress.earnedUnitsByRequirementId[field.id] =
      field.requiredUnits - 1;
    assert.equal(isGraduationCelebrationEligible(insufficient), false, field.ruleKey);
  }
});

test("必修区分の単位数が足りても、未取得の必修科目があれば対象外になる", (t) => {
  const state = setup(t);
  const snapshot = state(17, 124);
  assert.equal(snapshot.acquiredEnrollments.length, 30);

  snapshot.acquiredEnrollments = snapshot.acquiredEnrollments.slice(1);
  assert.equal(isGraduationCelebrationEligible(snapshot), false);
});

test("合計達成後、最後の区分を満たした学期確定で自動再生する", (t) => {
  const state = setup(t);
  const previous = state(17, 124);
  const field = previous.graduationRequirements.requirements.find(
    (rule) => rule.kind === "field",
  );
  assert.ok(field);
  previous.graduationProgress.earnedUnitsByRequirementId[field.id] =
    field.requiredUnits - 1;

  assert.equal(shouldCelebrateGraduation(previous, state(18, 124)), true);
  assert.equal(shouldCelebrateGraduation(previous, state(17, 124)), false);
  assert.equal(shouldCelebrateGraduation(state(18, 124), state(19, 125)), false);
});

test("取り込んだ区分のIDと必要単位を使い、表示設定に関係なく確認する", (t) => {
  const state = setup(t);
  const snapshot = state(17, 124);
  const rule = {
    ...snapshot.graduationRequirements.requirements.find(
      (rule) => rule.kind === "category",
    ),
    id: "imported:new-category",
    ruleKey: "new-category",
    requiredUnits: 3,
    displayRow: 0,
  };
  snapshot.graduationRequirements = {
    ...snapshot.graduationRequirements,
    requirements: [...snapshot.graduationRequirements.requirements, rule],
  };
  snapshot.graduationProgress.earnedUnitsByRequirementId[rule.id] = 2;
  assert.equal(isGraduationCelebrationEligible(snapshot), false);

  snapshot.graduationProgress.earnedUnitsByRequirementId[rule.id] = 3;
  assert.equal(isGraduationCelebrationEligible(snapshot), true);
});