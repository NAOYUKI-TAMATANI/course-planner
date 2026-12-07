import assert from "node:assert/strict";
import test from "node:test";
import { closeDatabase, openDatabase } from "../dist-electron/electron/database.js";
import {
  addCourseToBasket, removeCourseFromBasket, clearCourseBasket, registerBasketCourses, cancelEnrollment, saveDraftGrade, advanceTerm, readPlannerSnapshot,
} from "../dist-electron/electron/planner-repository.js";
import { calculateGpa } from "../dist-electron/src/lib/gpa.js";
import { createTestDatabase } from "./helpers/database.mjs";

// 指定した科目をまとめて履修登録し、履修記録を返す。
const register = (...courseIds) => {
  for (const courseId of courseIds) {
    addCourseToBasket(courseId);
  }
  assert.equal(registerBasketCourses(), courseIds.length);
  return readPlannerSnapshot().currentEnrollments;
};

test("カゴに追加・重複防止・個別削除・全削除ができる", (t) => {
  createTestDatabase(t);
  addCourseToBasket("c001");
  addCourseToBasket("c001");
  addCourseToBasket("c004");
  assert.deepEqual(readPlannerSnapshot().basketCourseIds, ["c001", "c004"]);

  removeCourseFromBasket("c001");
  assert.deepEqual(readPlannerSnapshot().basketCourseIds, ["c004"]);
  clearCourseBasket();
  assert.deepEqual(readPlannerSnapshot().basketCourseIds, []);
});

test("受講条件違反を拒否し、登録時に条件が変わっていても一括登録しない", (t) => {
  const { connection } = createTestDatabase(t);
  addCourseToBasket("c001");
  const beforeAdd = readPlannerSnapshot();

  for (const [courseId, reason] of [
    ["missing", /カタログ/],
    ["c003", /開講情報/],
    ["c099", /2年次以降/],
  ]) {
    assert.throws(() => addCourseToBasket(courseId), reason);
    assert.deepEqual(readPlannerSnapshot(), beforeAdd);
  }

  addCourseToBasket("c002");
  // カゴへの追加後に開講情報が未確定になった状況を再現する。
  connection.prepare(
    "UPDATE courses SET offerings_confirmed = 0 WHERE id = 'c002'",
  ).run();
  const beforeRegister = readPlannerSnapshot();

  assert.throws(() => registerBasketCourses(), /開講情報/);
  assert.deepEqual(readPlannerSnapshot(), beforeRegister);
  assert.equal(connection.prepare("SELECT COUNT(*) FROM enrollments").pluck().get(), 0);
});

test("カゴから登録でき、履修中の科目は再登録を拒否し、取消できる", (t) => {
  createTestDatabase(t);
  assert.throws(() => registerBasketCourses(), /カゴに科目を追加/);
  const [enrollment] = register("c001");

  assert.deepEqual(readPlannerSnapshot().basketCourseIds, []);
  assert.equal(enrollment.courseId, "c001");
  assert.equal(enrollment.courseName, "アカデミックリテラシー");
  assert.equal(enrollment.units, 1);
  assert.equal(enrollment.draftGrade, null);
  const before = readPlannerSnapshot();

  assert.throws(() => addCourseToBasket("c001"), /履修登録済み/);
  assert.throws(() => cancelEnrollment(-1), /取り消せる履修記録/);
  assert.deepEqual(readPlannerSnapshot(), before);

  assert.deepEqual(cancelEnrollment(enrollment.id), []);
  assert.deepEqual(readPlannerSnapshot().currentEnrollments, []);
  assert.equal(register("c001").length, 1);
});

test("仮成績とカゴは再接続後も残り、確定前はGPAと取得単位に入らない", (t) => {
  const { directory } = createTestDatabase(t);
  const [enrollment] = register("c001");
  saveDraftGrade(enrollment.id, "B");
  saveDraftGrade(enrollment.id, "A");
  addCourseToBasket("c004");

  closeDatabase();
  openDatabase(directory, true);
  const snapshot = readPlannerSnapshot();

  assert.equal(snapshot.currentEnrollments[0].id, enrollment.id);
  assert.equal(snapshot.currentEnrollments[0].draftGrade, "A");
  assert.deepEqual(snapshot.basketCourseIds, ["c004"]);
  assert.deepEqual(snapshot.acquiredEnrollments, []);
  assert.deepEqual(snapshot.gpaEntries, []);
  assert.equal(calculateGpa(snapshot.gpaEntries), null);
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 0);
});

test("成績未入力の科目がある場合は学期を更新しない", (t) => {
  createTestDatabase(t);
  const [first] = register("c001", "c004");
  saveDraftGrade(first.id, "S");
  const before = readPlannerSnapshot();

  assert.throws(() => advanceTerm(), /すべての履修中の科目の成績/);
  assert.deepEqual(readPlannerSnapshot(), before);
});

test("学期更新で成績・F履歴・単位を確定し、次Qのカゴを整理する", (t) => {
  const { connection } = createTestDatabase(t);
  const enrollments = register("c001", "c002", "c004", "c005");
  const grades = { c001: "S", c002: "A", c004: "F", c005: "N" };
  for (const enrollment of enrollments) {
    saveDraftGrade(enrollment.id, grades[enrollment.courseId]);
  }
  addCourseToBasket("c007");
  addCourseToBasket("c009");

  const result = advanceTerm();
  const snapshot = readPlannerSnapshot();

  assert.equal(result.removedCourseNames.length, 1);
  assert.match(result.removedCourseNames[0], /情報リテラシー/);
  assert.deepEqual(result.grantedCourseNames, []);
  assert.deepEqual(snapshot.basketCourseIds, ["c009"]);
  assert.deepEqual(snapshot.currentTerm, {
    id: 2,
    termNo: 2,
    academicYear: 2027,
    quarter: 2,
    yearLevel: 1,
    closedAt: null,
  });
  assert.deepEqual(snapshot.currentEnrollments, []);
  assert.deepEqual(
    snapshot.acquiredEnrollments.map(({ courseId, grade }) => [courseId, grade]).sort(),
    [["c001", "S"], ["c002", "A"], ["c005", "N"]],
  );
  assert.equal(snapshot.failedEnrollments.length, 1);
  assert.equal(snapshot.failedEnrollments[0].courseId, "c004");
  assert.equal(snapshot.failedEnrollments[0].grade, "F");
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 3);
  assert.equal(calculateGpa(snapshot.gpaEntries), 7 / 3);
  assert.ok(connection.prepare("SELECT closed_at FROM terms WHERE id = 1").pluck().get());
  assert.equal(
    connection.prepare("SELECT COUNT(*) FROM enrollments WHERE draft_grade IS NOT NULL").pluck().get(), 0);

  const finalizedId = enrollments[0].id;
  assert.throws(() => cancelEnrollment(finalizedId), /取り消せる履修記録/);
  assert.throws(() => saveDraftGrade(finalizedId, "B"), /仮成績を保存できる/);
  assert.throws(() => addCourseToBasket("c001"), /習得済み/);
  assert.deepEqual(readPlannerSnapshot(), snapshot);
});

test("Fの後に再履修で合格しても初回Fと履修回数が残り、再接続後も維持する", (t) => {
  const { directory, connection } = createTestDatabase(t);
  const [first] = register("c004");
  saveDraftGrade(first.id, "F");
  advanceTerm();

  const [second] = register("c004");
  saveDraftGrade(second.id, "A");
  advanceTerm();
  const snapshot = readPlannerSnapshot();

  assert.equal(snapshot.currentTerm.termNo, 3);
  assert.equal(snapshot.failedEnrollments.length, 1);
  assert.equal(snapshot.failedEnrollments[0].attemptNumber, 1);
  assert.equal(snapshot.acquiredEnrollments.length, 1);
  assert.equal(snapshot.acquiredEnrollments[0].grade, "A");
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 1);
  assert.equal(calculateGpa(snapshot.gpaEntries), 1.5);
  assert.deepEqual(
    connection.prepare(
      "SELECT attempt_number, status, grade FROM enrollments WHERE course_id = 'c004' ORDER BY attempt_number",
    ).all(),
    [
      { attempt_number: 1, status: "failed", grade: "F" },
      { attempt_number: 2, status: "acquired", grade: "A" },
    ],
  );

  closeDatabase();
  openDatabase(directory, true);
  assert.deepEqual(readPlannerSnapshot(), snapshot);
});

test("Q4を締めると翌年度・次年次のQ1へ進む", (t) => {
  createTestDatabase(t);
  for (let quarter = 1; quarter <= 4; quarter++) {
    const [enrollment] = register("c004");
    saveDraftGrade(enrollment.id, "F");
    advanceTerm();
  }
  const snapshot = readPlannerSnapshot();

  assert.deepEqual(snapshot.currentTerm, {
    id: 5,
    termNo: 5,
    academicYear: 2028,
    quarter: 1,
    yearLevel: 2,
    closedAt: null,
  });
  assert.equal(snapshot.failedEnrollments.length, 4);
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 0);
  assert.equal(calculateGpa(snapshot.gpaEntries), 0);
});

test("履修0科目でも過去の成績を保って次Qへ進み、再接続後も保存される", (t) => {
  const { connection, directory } = createTestDatabase(t);
  const enrollments = register("c001", "c004");
  for (const enrollment of enrollments) {
    saveDraftGrade(enrollment.id, enrollment.courseId === "c001" ? "S" : "F");
  }
  advanceTerm();
  const before = readPlannerSnapshot();

  // 空き学期を進めても、以前の取得単位・GPA・F履歴は維持する。
  assert.deepEqual(advanceTerm(), {
    removedCourseNames: [],
    grantedCourseNames: [],
  });
  const after = readPlannerSnapshot();
  assert.equal(after.currentTerm.termNo, 3);
  for (const key of [
    "acquiredEnrollments", "failedEnrollments", "gpaEntries", "graduationProgress",
  ]) {
    assert.deepEqual(after[key], before[key], key);
  }
  assert.deepEqual(after.currentEnrollments, []);
  assert.ok(connection.prepare(
    "SELECT closed_at FROM terms WHERE term_no = 2",
  ).pluck().get());

  closeDatabase();
  openDatabase(directory, true);
  assert.deepEqual(readPlannerSnapshot(), after);
  assert.equal(register("c009").length, 1);
});

test("履修0科目のQ4を終了すると翌年度・次年次のQ1へ進む", (t) => {
  const { connection } = createTestDatabase(t);
  for (let quarter = 1; quarter <= 4; quarter++) {
    assert.equal(readPlannerSnapshot().currentTerm.quarter, quarter);
    advanceTerm();
  }

  const snapshot = readPlannerSnapshot();
  assert.deepEqual(snapshot.currentTerm, {
    id: 5,
    termNo: 5,
    academicYear: 2028,
    quarter: 1,
    yearLevel: 2,
    closedAt: null,
  });
  assert.equal(connection.prepare(
    "SELECT COUNT(*) FROM enrollments",
  ).pluck().get(), 0);
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 0);
  assert.equal(calculateGpa(snapshot.gpaEntries), null);
});

test("履修0科目でも32学期を消費して終了し、33学期には進まない", (t) => {
  const { connection, directory } = createTestDatabase(t);

  // 空き学期も上限に含め、32学期すべてを終了する。
  for (let termNo = 1; termNo <= 32; termNo++) {
    assert.equal(readPlannerSnapshot().currentTerm.termNo, termNo);
    advanceTerm();
  }

  const snapshot = readPlannerSnapshot();
  assert.equal(snapshot.currentTerm.termNo, 32);
  assert.equal(snapshot.currentTerm.yearLevel, 8);
  assert.equal(snapshot.currentTerm.quarter, 4);
  assert.ok(snapshot.currentTerm.closedAt);
  assert.equal(connection.prepare(
    "SELECT COUNT(*) FROM terms",
  ).pluck().get(), 32);
  assert.equal(connection.prepare(
    "SELECT COUNT(*) FROM terms WHERE closed_at IS NOT NULL",
  ).pluck().get(), 32);
  assert.equal(connection.prepare(
    "SELECT COUNT(*) FROM enrollments",
  ).pluck().get(), 0);

  assert.throws(() => advanceTerm(), /すでに終了/);
  assert.throws(() => addCourseToBasket("c009"), /すべて終了/);
  assert.deepEqual(readPlannerSnapshot(), snapshot);

  closeDatabase();
  openDatabase(directory, true);
  assert.deepEqual(readPlannerSnapshot(), snapshot);
});