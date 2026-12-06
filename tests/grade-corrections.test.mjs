import assert from "node:assert/strict";
import test from "node:test";
import { closeDatabase, openDatabase } from "../dist-electron/electron/database.js";
import {
  addCourseToBasket, registerBasketCourses, saveDraftGrade, advanceTerm, correctGrade, enableQualification, readPlannerSnapshot,
} from "../dist-electron/electron/planner-repository.js";
import { calculateGpa } from "../dist-electron/src/lib/gpa.js";
import { createTestDatabase } from "./helpers/database.mjs";

// 指定した科目を履修登録し、履修記録のIDを返す。
const register = (courseId) => {
  addCourseToBasket(courseId);
  assert.equal(registerBasketCourses(), 1);
  const enrollment = readPlannerSnapshot().currentEnrollments.find(
    (row) => row.courseId === courseId,
  );
  assert.ok(enrollment);
  return enrollment.id;
};

// 履修登録から学期更新まで進め、訂正テスト用の確定済み成績を作る。
const finish = (courseId, grade) => {
  const id = register(courseId);
  saveDraftGrade(id, grade);
  advanceTerm();
  return id;
};

test("成績訂正でGPAを更新し、理由と履歴を再接続後も保存する", (t) => {
  const { directory } = createTestDatabase(t);
  const id = finish("c001", "S");
  const before = readPlannerSnapshot();
  assert.equal(calculateGpa(before.gpaEntries), 4);

  correctGrade(id, "S", "N", "成績票の確認");
  assert.equal(calculateGpa(readPlannerSnapshot().gpaEntries), null);

  const longReason = "あ".repeat(500);
  correctGrade(id, "N", "A", longReason);
  correctGrade(id, "A", "C", "再");
  const snapshot = readPlannerSnapshot();

  assert.deepEqual(snapshot.currentTerm, before.currentTerm);
  assert.deepEqual(snapshot.acquiredEnrollments, [
    { ...before.acquiredEnrollments[0], grade: "C" },
  ]);
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 1);
  assert.equal(calculateGpa(snapshot.gpaEntries), 1);
  assert.deepEqual(
    snapshot.gradeCorrections
      .map(({ previousGrade, correctedGrade, reason }) => [
        previousGrade, correctedGrade, reason,
      ])
      .reverse(),
    [
      ["S", "N", "成績票の確認"],
      ["N", "A", longReason],
      ["A", "C", "再"],
    ],
  );
  for (const correction of snapshot.gradeCorrections) {
    assert.equal(correction.enrollmentId, id);
    assert.ok(correction.correctedAt);
  }

  closeDatabase();
  openDatabase(directory, true);
  assert.deepEqual(readPlannerSnapshot(), snapshot);
});

test("同じ評価・理由未入力・501文字以上・古い評価からの訂正を拒否する", (t) => {
  createTestDatabase(t);
  const id = finish("c001", "S");
  const before = readPlannerSnapshot();

  for (const [previous, next, reason, message] of [
    ["S", "S", "確認", /異なる評価/],
    ["S", "A", "", /訂正理由/],
    ["S", "A", " ", /訂正理由/],
    ["S", "A", "あ".repeat(501), /訂正理由/],
    ["A", "B", "古い評価からの訂正", /訂正対象/],
  ]) {
    assert.throws(() => correctGrade(id, previous, next, reason), message);
    assert.deepEqual(readPlannerSnapshot(), before);
  }

  correctGrade(id, "S", "A", "成績票を確認");
  const corrected = readPlannerSnapshot();
  assert.throws(() => correctGrade(id, "S", "A", "再送"), /訂正対象/);
  assert.deepEqual(readPlannerSnapshot(), corrected);
});

test("履修中・F履歴・資格認定・存在しない記録の訂正とFへの訂正を拒否する", (t) => {
  createTestDatabase(t);
  const acquiredId = finish("c001", "S");
  const failedId = finish("c004", "F");
  const enrolledId = register("c009");
  enableQualification("qualification-boki-3");
  const before = readPlannerSnapshot();
  const recognized = before.acquiredEnrollments.find(
    (row) => row.sourceType === "qualification",
  );
  assert.ok(recognized);

  for (const [id, previous, next, message] of [
    [enrolledId, "S", "A", /訂正対象/],
    [failedId, "F", "A", /訂正対象/],
    [recognized.id, "N", "A", /訂正対象/],
    [-1, "S", "A", /訂正対象/],
    [acquiredId, "S", "F", /CHECK constraint/],
  ]) {
    assert.throws(() => correctGrade(id, previous, next, "確認"), message);
    assert.deepEqual(readPlannerSnapshot(), before);
  }
});


test("訂正履歴の改変・削除と、確定済みの成績の直接変更・削除を拒否する", (t) => {
  const { connection } = createTestDatabase(t);
  const id = finish("c001", "S");
  correctGrade(id, "S", "A", "成績票の確認")
  const before = readPlannerSnapshot();

  for (const sql of [
    "UPDATE grade_corrections SET reason = '改変'",
    "DELETE FROM grade_corrections",
    "UPDATE enrollments SET grade = 'B' WHERE id = ?",
    "DELETE FROM enrollments WHERE id = ?",
  ]) {
    assert.throws(
      () => sql.includes("?")
        ? connection.prepare(sql).run(id)
        : connection.prepare(sql).run(),
      /変更できません|削除できません/,
    );
    assert.deepEqual(readPlannerSnapshot(), before);
  }
});
