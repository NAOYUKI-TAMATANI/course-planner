import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "../dist-electron/electron/database.js";
import { writeDatabaseBackup } from "../dist-electron/electron/database-backup.js";
import {
  addCourseToBasket, registerBasketCourses, cancelEnrollment, saveDraftGrade, advanceTerm, correctGrade, readPlannerSnapshot,
} from "../dist-electron/electron/planner-repository.js";
import { calculateGpa } from "../dist-electron/src/lib/gpa.js";
import { createTestDatabase } from "./helpers/database.mjs";

test("第32学期で履修を終了し、終了後も成績訂正・バックアップ・保存ができる", async (t) => {
  const { connection, directory } = createTestDatabase(t);

  // 同じ科目をFで再履修し続け、最終学期だけ合格させて在籍終了後の状態を作る。
  for (let termNo = 1; termNo <= 32; termNo++) {
    assert.equal(readPlannerSnapshot().currentTerm.termNo, termNo);
    addCourseToBasket("c004");
    assert.equal(registerBasketCourses(), 1);
    const [enrollment] = readPlannerSnapshot().currentEnrollments;

    saveDraftGrade(enrollment.id, termNo === 32 ? "A" : "F");
    if (termNo === 32) {
      addCourseToBasket("c009");
    }
    const result = advanceTerm();
    if (termNo === 32) {
      assert.deepEqual(result.removedCourseNames, ["協調の手法"]);
      assert.deepEqual(result.grantedCourseNames, []);
    }
  }

  const snapshot = readPlannerSnapshot();
  assert.ok(snapshot.currentTerm.closedAt);
  assert.deepEqual(
    { ...snapshot.currentTerm, closedAt: null },
    {
      id: 32,
      termNo: 32,
      academicYear: 2034,
      quarter: 4,
      yearLevel: 8,
      closedAt: null,
    },
  );

  assert.equal(connection.prepare("SELECT COUNT(*) FROM terms").pluck().get(), 32);
  assert.equal(
    connection.prepare("SELECT COUNT(*) FROM terms WHERE closed_at IS NOT NULL").pluck().get(),
    32,
  );

  assert.deepEqual(snapshot.currentEnrollments, []);
  assert.deepEqual(snapshot.basketCourseIds, []);
  assert.equal(snapshot.failedEnrollments.length, 31);
  assert.equal(snapshot.acquiredEnrollments.length, 1);
  assert.equal(snapshot.acquiredEnrollments[0].grade, "A");
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 1);
  assert.equal(calculateGpa(snapshot.gpaEntries), 3 / 32);

  const id = snapshot.acquiredEnrollments[0].id;
  assert.throws(() => advanceTerm(), /すでに終了/);
  assert.throws(() => addCourseToBasket("c009"), /すべて終了/);
  assert.throws(() => registerBasketCourses(), /締め切られ/);
  assert.throws(() => cancelEnrollment(id), /取り消せる履修記録/);
  assert.throws(() => saveDraftGrade(id, "B"), /仮成績を保存できる/);
  assert.deepEqual(readPlannerSnapshot(), snapshot);

  correctGrade(id, "A", "S", "最終学期確定後の訂正");
  const corrected = readPlannerSnapshot();
  assert.deepEqual(corrected.currentTerm, snapshot.currentTerm);
  assert.deepEqual(corrected.failedEnrollments, snapshot.failedEnrollments);
  assert.equal(corrected.acquiredEnrollments[0].grade, "S");
  assert.equal(corrected.graduationProgress.totalEarnedUnits, 1);
  assert.equal(calculateGpa(corrected.gpaEntries), 4 / 32);
  assert.equal(corrected.gradeCorrections.length, 1);
  assert.equal(corrected.gradeCorrections[0].reason, "最終学期確定後の訂正");

  const backupPath = join(directory, "completed.sqlite3");
  await writeDatabaseBackup(connection, backupPath);
  const backup = new Database(backupPath, { readonly: true, fileMustExist: true });

  try {
    assert.deepEqual(readPlannerSnapshot(backup), corrected);
  } finally {
    backup.close();
  }

  closeDatabase();
  openDatabase(directory, true);
  assert.deepEqual(readPlannerSnapshot(), corrected);
});