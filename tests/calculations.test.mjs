import assert from "node:assert/strict";
import test from "node:test";
import { getCourseRestriction, meetsCoursePrerequisites } from "../dist-electron/src/lib/course-eligibility.js";
import { calculateGpa } from "../dist-electron/src/lib/gpa.js";
import { calculateGraduationProgress } from "../dist-electron/src/lib/graduation-progress.js";
import { readPlannerSnapshot } from "../dist-electron/electron/planner-repository.js";
import { createTestDatabase } from "./helpers/database.mjs";

// 科目ID・単位数・評価から、テスト用の取得済み記録を作る。
const acquired = (rows) =>
  rows.map(([courseId, units, grade = "A"], index) => ({
    id: index + 1,
    courseId,
    courseName: courseId,
    units,
    grade,
    sourceType: "course",
    yearLevel: 1,
    quarter: 1,
  }));

  // 要件IDごとの取得単位を、比較しやすいルールキーごとの一覧にする。
const earnedByRule = (graduation, progress) =>
  Object.fromEntries(
    graduation.requirements.map(({ id, ruleKey }) => [
      ruleKey,
      progress.earnedUnitsByRequirementId[id],
    ]),
  );

test("年次・開講Q・取得済み・前提科目・在籍終了を判定する", (t) => {
  createTestDatabase(t);
  const snapshot = readPlannerSnapshot();

  assert.equal(getCourseRestriction("c002", snapshot), null);
  assert.match(getCourseRestriction("missing", snapshot), /カタログ/);
  assert.match(getCourseRestriction("c099", snapshot), /2年次以降/);
  assert.match(getCourseRestriction("c003", snapshot), /開講情報/);
  assert.match(
    getCourseRestriction("c002", { ...snapshot, courseOfferings: [] }),
    /開講情報/,
  );
  assert.match(
    getCourseRestriction("c002", {
      ...snapshot,
      acquiredEnrollments: acquired([["c002", 1]]),
    }),
    /習得済み/,
  );

  const q2 = {
    ...snapshot,
    currentTerm: { ...snapshot.currentTerm, quarter: 2 },
  };
  assert.match(getCourseRestriction("c003", q2), /前提科目/);
  assert.equal(
    getCourseRestriction("c003", {
      ...q2,
      acquiredEnrollments: acquired([["c002", 1]]),
    }),
    null,
  );
  assert.match(
    getCourseRestriction("c002", {
      ...snapshot,
      currentTerm: { ...snapshot.currentTerm, closedAt: "2027-04-01" },
    }),
    /すべて終了/,
  );
});

test("前提科目は同じグループ内がOR、異なるグループ間がANDになる", () => {
  const prerequisites = [
    { courseId: "target", prerequisiteId: "a", groupNo: 1 },
    { courseId: "target", prerequisiteId: "b", groupNo: 1 },
    { courseId: "target", prerequisiteId: "c", groupNo: 2 },
    { courseId: "other", prerequisiteId: "d", groupNo: 1 },
  ];
  const check = (ids) =>
    meetsCoursePrerequisites("target", prerequisites, new Set(ids));

  assert.equal(check([]), false);
  assert.equal(check(["a"]), false);
  assert.equal(check(["c"]), false);
  assert.equal(check(["a", "c"]), true);
  assert.equal(check(["b", "c"]), true);
  assert.equal(meetsCoursePrerequisites("none", prerequisites, new Set()), true);
});

test("S・A・B・C・FのGPは4・3・2・1・0になる", () => {
  for (const [grade, expected] of [
    ["S", 4], ["A", 3], ["B", 2], ["C", 1], ["F", 0],
  ]) {
    assert.equal(calculateGpa([{ grade, units: 1 }]), expected, grade);
  }
});

test("GPAは単位数で重みを付け、表示用の丸めは行わない", () => {
  assert.equal(
    calculateGpa([{ grade: "S", units: 2 }, { grade: "B", units: 1 }]),
    10 / 3,
  );
});

test("Fの1単位と再履修Aの1単位はGPA1.50になり、Nは除外される", () => {
  assert.equal(
    calculateGpa([
      { grade: "F", units: 1 },
      { grade: "A", units: 1 },
      { grade: "N", units: 10 },
    ]),
    1.5,
  );
});

test("GPAの対象がない場合とNだけの場合はnullになる", () => {
  assert.equal(calculateGpa([]), null);
  assert.equal(calculateGpa([{ grade: "N", units: 2 }]), null);
});

test("取得済み科目がなければ卒業要件の取得単位はすべて0になる", (t) => {
  createTestDatabase(t);
  const { graduationRequirements } = readPlannerSnapshot();
  const progress = calculateGraduationProgress(graduationRequirements, []);

  assert.equal(graduationRequirements.requirementSet.totalUnits, 124);
  assert.equal(progress.totalEarnedUnits, 0);
  for (const [id, units] of Object.entries(progress.earnedUnitsByRequirementId)) {
    assert.equal(units, 0, id);
  }
});

test("必修・専門・分野・N認定を集計し、総取得単位は重複加算しない", (t) => {
  createTestDatabase(t);
  const { graduationRequirements } = readPlannerSnapshot();
  const progress = calculateGraduationProgress(
    graduationRequirements,
    acquired([
      ["c001", 1],
      ["c097", 1],
      ["c127", 2],
      ["c149", 1, "N"],
      ["c222", 2],
    ]),
  );

  assert.equal(progress.totalEarnedUnits, 7);
  assert.deepEqual(earnedByRule(graduationRequirements, progress), {
    basic: 1,
    language: 0,
    liberal: 0,
    "major-base": 1,
    major: 5,
    free: 7,
    total: 7,
    field_0: 2,
    "field-1": 1,
    "field-2": 0,
    "field-3": 2,
  });
});

test("同じ科目の取得済み記録が重複しても取得単位は一度だけ数える", (t) => {
  createTestDatabase(t);
  const { graduationRequirements } = readPlannerSnapshot();
  const progress = calculateGraduationProgress(
    graduationRequirements,
    acquired([["c097", 2], ["c097", 2], ["c001", 1]]),
  );
  const earned = earnedByRule(graduationRequirements, progress);

  assert.equal(progress.totalEarnedUnits, 3);
  assert.equal(earned["major-base"], 2);
  assert.equal(earned.basic, 1);
});