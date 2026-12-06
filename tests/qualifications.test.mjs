import assert from "node:assert/strict";
import test from "node:test";
import { closeDatabase, openDatabase } from "../dist-electron/electron/database.js";
import {
  addCourseToBasket, registerBasketCourses, cancelEnrollment, saveDraftGrade, advanceTerm, enableQualification, disableQualification, readPlannerSnapshot,
} from "../dist-electron/electron/planner-repository.js";
import { calculateGpa } from "../dist-electron/src/lib/gpa.js";
import { createTestDatabase } from "./helpers/database.mjs";

const qualificationId = "qualification-boki-3";

// テストの準備で使う履修登録と成績確定を、共通処理にまとめる。
const register = (courseId) => {
  addCourseToBasket(courseId);
  assert.equal(registerBasketCourses(), 1);
  const enrollment = readPlannerSnapshot().currentEnrollments.find(
    (row) => row.courseId === courseId,
  );
  assert.ok(enrollment);
  return enrollment.id;
};

const finish = (courseId, grade) => {
  const id = register(courseId);
  saveDraftGrade(id, grade);
  advanceTerm();
  return id;
};

// 資格取消時の影響を検証するため、c004に前提科目を追加する。
const addPrerequisite = (connection, prerequisiteId = "c149") => {
  connection.prepare(
    "INSERT INTO course_prerequisites (course_id, prerequisite_id, group_no) VALUES ('c004', ?, 1)",
  ).run(prerequisiteId);
};

test("資格ONで2科目をN認定し、カゴから外して二重認定を防ぐ", (t) => {
  createTestDatabase(t);
  addCourseToBasket("c149");
  addCourseToBasket("c150");
  assert.equal(enableQualification(qualificationId).length, 2);
  const snapshot = readPlannerSnapshot();

  assert.deepEqual(snapshot.basketCourseIds, []);
  assert.deepEqual(
    snapshot.acquiredEnrollments.map(({ courseId, grade, sourceType, units }) =>
      [courseId, grade, sourceType, units]).sort(),
    [["c149", "N", "qualification", 1], ["c150", "N", "qualification", 1]],
  );
  assert.equal(snapshot.qualificationSettings.find(
    (row) => row.id === qualificationId,
  )?.enabled, true);
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 2);
  assert.equal(calculateGpa(snapshot.gpaEntries), null);

  assert.deepEqual(enableQualification(qualificationId), []);
  assert.deepEqual(readPlannerSnapshot(), snapshot);
  assert.throws(() => enableQualification("missing"), /資格が見つかりません/);
  assert.throws(() => disableQualification("missing"), /資格が見つかりません/);
  assert.deepEqual(readPlannerSnapshot(), snapshot);
});

test("取得済み・履修中には重複認定せず、通常取消後にNを付与する", (t) => {
  createTestDatabase(t);
  finish("c149", "A");
  const pendingId = register("c150");
  assert.deepEqual(enableQualification(qualificationId), []);
  const pending = readPlannerSnapshot();
  assert.equal(pending.currentEnrollments.length, 1);
  assert.equal(pending.acquiredEnrollments.length, 1);

  assert.equal(cancelEnrollment(pendingId).length, 1);
  const snapshot = readPlannerSnapshot();
  assert.deepEqual(snapshot.currentEnrollments, []);
  assert.deepEqual(
    snapshot.acquiredEnrollments.map(({ courseId, grade, sourceType }) =>
      [courseId, grade, sourceType]).sort(),
    [["c149", "A", "course"], ["c150", "N", "qualification"]],
  );
  assert.equal(calculateGpa(snapshot.gpaEntries), 3);

  assert.equal(disableQualification(qualificationId).revokedCourseNames.length, 1);
  const disabled = readPlannerSnapshot();
  assert.equal(disabled.acquiredEnrollments.length, 1);
  assert.equal(disabled.acquiredEnrollments[0].courseId, "c149");
  assert.equal(disabled.acquiredEnrollments[0].grade, "A");
  assert.equal(disabled.graduationProgress.totalEarnedUnits, 1);
});

test("過去Fを保ち、認定取消・再認定と取消履歴を再接続後も保存する", (t) => {
  const { connection, directory } = createTestDatabase(t);
  finish("c149", "F");
  assert.equal(enableQualification(qualificationId).length, 2);
  const recognized = readPlannerSnapshot();
  assert.equal(recognized.failedEnrollments.length, 1);
  assert.equal(recognized.graduationProgress.totalEarnedUnits, 2);
  assert.equal(calculateGpa(recognized.gpaEntries), 0);

  const readOriginal = connection.prepare(
    "SELECT id, course_id, source_id, grade, confirmed_at FROM enrollments WHERE source_type = 'qualification' ORDER BY id",
  );
  const originalRows = readOriginal.all();
  assert.equal(disableQualification(qualificationId).revokedCourseNames.length, 2);
  const disabled = readPlannerSnapshot();

  assert.deepEqual(disabled.acquiredEnrollments, []);
  assert.deepEqual(disabled.failedEnrollments, recognized.failedEnrollments);

  assert.equal(disabled.graduationProgress.totalEarnedUnits, 0);
  assert.equal(disabled.qualificationSettings.find(
    (row) => row.id === qualificationId,
  )?.enabled, false);
  assert.equal(disabled.qualificationRevocations.length, 2);
  assert.ok(disabled.qualificationRevocations.every(
    (row) => row.confirmedAt && row.revokedAt,
  ));
  assert.deepEqual(readOriginal.all(), originalRows);
  assert.deepEqual(disableQualification(qualificationId), {
    revokedCourseNames: [],
    removedBasketCourseNames: [],
  });
  assert.deepEqual(readPlannerSnapshot(), disabled);

  assert.equal(enableQualification(qualificationId).length, 2);
  const restored = readPlannerSnapshot();
  const oldIds = new Set(originalRows.map((row) => row.id));
  assert.equal(restored.acquiredEnrollments.length, 2);
  assert.ok(restored.acquiredEnrollments.every((row) => !oldIds.has(row.id)));
  assert.deepEqual(restored.qualificationRevocations, disabled.qualificationRevocations);
  assert.deepEqual(restored.failedEnrollments, recognized.failedEnrollments);
  assert.equal(calculateGpa(restored.gpaEntries), 0);

  closeDatabase();
  openDatabase(directory, true);
  assert.deepEqual(readPlannerSnapshot(), restored);
});

test("履修中に資格ONにしてFで確定すると、学期更新後にNを付与する", (t) => {
  createTestDatabase(t);
  const id = register("c149");
  assert.equal(enableQualification(qualificationId).length, 1);
  saveDraftGrade(id, "F");
  assert.equal(advanceTerm().grantedCourseNames.length, 1);
  const snapshot = readPlannerSnapshot();

  assert.deepEqual(
    snapshot.acquiredEnrollments.map((row) => row.courseId).sort(),
    ["c149", "c150"],
  );
  assert.equal(snapshot.failedEnrollments.length, 1);
  assert.equal(snapshot.failedEnrollments[0].courseId, "c149");
  assert.equal(snapshot.failedEnrollments[0].grade, "F");
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 2);
  assert.equal(calculateGpa(snapshot.gpaEntries), 0);
});

test("資格取消で前提を失う科目がカゴだけにある場合は外し、通知用の科目名を返す", (t) => {
  const { connection } = createTestDatabase(t);
  enableQualification(qualificationId);
  addPrerequisite(connection);
  addCourseToBasket("c004");
  addCourseToBasket("c009");
  const result = disableQualification(qualificationId);
  const snapshot = readPlannerSnapshot();

  assert.equal(result.revokedCourseNames.length, 2);
  assert.deepEqual(result.removedBasketCourseNames, ["文献･情報調査法"]);
  assert.deepEqual(snapshot.basketCourseIds, ["c009"]);
  assert.deepEqual(snapshot.acquiredEnrollments, []);
  assert.equal(snapshot.qualificationRevocations.length, 2);
});

for (const [label, finalized] of [["履修中", false], ["取得済み", true]]) {
  test(`資格取消で${label}の科目の前提が崩れる場合は変更全体を取り消す`, (t) => {
    const { connection } = createTestDatabase(t);
    enableQualification(qualificationId);
    addPrerequisite(connection);
    const id = register("c004");
    if (finalized) {
      saveDraftGrade(id, "A");
      advanceTerm();
    }
    const before = readPlannerSnapshot();

    assert.throws(() => disableQualification(qualificationId), /前提科目が不足/);
    assert.deepEqual(readPlannerSnapshot(), before);
  });
}

test("同じORグループの別科目で前提を満たせる場合は資格を取り消せる", (t) => {
  const { connection } = createTestDatabase(t);
  finish("c001", "S");
  enableQualification(qualificationId);
  addPrerequisite(connection, "c149");
  addPrerequisite(connection, "c001");
  const id = register("c004");
  assert.equal(disableQualification(qualificationId).revokedCourseNames.length, 2);
  const snapshot = readPlannerSnapshot();

  assert.equal(snapshot.currentEnrollments[0].id, id);
  assert.equal(snapshot.currentEnrollments[0].courseId, "c004");
  assert.equal(snapshot.acquiredEnrollments.length, 1);
  assert.equal(snapshot.acquiredEnrollments[0].courseId, "c001");
  assert.equal(snapshot.qualificationRevocations.length, 2);
  assert.equal(calculateGpa(snapshot.gpaEntries), 4);
});