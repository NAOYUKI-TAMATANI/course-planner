import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { closeDatabase, getDatabase, installRestoreCandidate } from "../dist-electron/electron/database.js";
import { writeDatabaseBackup } from "../dist-electron/electron/database-backup.js";
import { prepareRestoreCandidate } from "../dist-electron/electron/database-restore.js";
import { calculateGpa } from "../dist-electron/src/lib/gpa.js";
import { createTestDatabase } from "./helpers/database.mjs";
import { correctGrade, readPlannerSnapshot } from "../dist-electron/electron/planner-repository.js";
import { openPlannerDatabase } from "../dist-electron/electron/database-startup.js"

// 移行テストで使う、版2・旧形式のDBを再現するSQL。
const version2Schema = `
  DROP TRIGGER protect_finalized_enrollment_update;
  DROP TABLE grade_corrections;
  CREATE TRIGGER protect_finalized_enrollment_update
  BEFORE UPDATE ON enrollments
  WHEN OLD.status <> 'enrolled' AND (
    NEW.id IS NOT OLD.id OR NEW.course_id IS NOT OLD.course_id
    OR NEW.attempt_number IS NOT OLD.attempt_number OR NEW.term_id IS NOT OLD.term_id
    OR NEW.source_type IS NOT OLD.source_type OR NEW.source_id IS NOT OLD.source_id
    OR NEW.grade IS NOT OLD.grade OR NEW.draft_grade IS NOT OLD.draft_grade
    OR NEW.course_name_snapshot IS NOT OLD.course_name_snapshot
    OR NEW.units_snapshot IS NOT OLD.units_snapshot OR NEW.registered_at IS NOT OLD.registered_at
    OR NEW.confirmed_at IS NOT OLD.confirmed_at OR NEW.legacy_record IS NOT OLD.legacy_record
    OR (
      (NEW.status IS NOT OLD.status OR NEW.revoked_at IS NOT OLD.revoked_at)
      AND NOT (
        OLD.status = 'acquired' AND OLD.source_type <> 'course'
        AND NEW.status = 'recognition_revoked'
        AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
      )
    )
  )
  BEGIN
    SELECT RAISE(ABORT, '確定済みの履修・成績は変更できません');
  END;
  PRAGMA user_version = 2;
`;

const legacyFixture = `
  CREATE TABLE courses (id TEXT PRIMARY KEY, name TEXT, units INTEGER, year INTEGER);
  CREATE TABLE enrollments (
    course_id TEXT PRIMARY KEY, status TEXT, grade TEXT,
    acquired_term INTEGER, attempt_term INTEGER, acquired_order INTEGER
  );
  CREATE TABLE grade_drafts (course_id TEXT, grade TEXT);
  CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE enrollment_history (
    id INTEGER PRIMARY KEY, course_id TEXT, status TEXT, grade TEXT, attempt_term INTEGER
  );
  INSERT INTO courses VALUES
    ('academic-literacy', '旧アカデミック', 2 , 1),
    ('c005', '旧情報基礎A', 1 , 1),
    ('c007', '旧情報リテラシー', 1 , 1),
    ('retired-course', '廃止科目', 3 , NULL);
  INSERT INTO enrollments VALUES
    ('academic-literacy', 'acquired', 'S', 2 , 2, 1),
    ('c005', 'failed', 'F', NULL , 2, NULL),
    ('c007', 'enrolled', 'B', NULL , 3, NULL),
    ('retired-course', 'acquired', 'N', 0 , NULL, 2);
  INSERT INTO grade_drafts VALUES ('c007','A');
  INSERT INTO enrollment_history VALUES (1, 'c005','failed', 'F', 1);
  INSERT INTO app_state VALUES
    ('current_term', '3'),
    ('qualification_enabled', '1'),
    ('selected_ids', '["academic-literacy", "c003","c007","c009"]');
`;

// 指定した形式のテスト用DBファイルを、一時フォルダーに作る。
const createOldDatabase = async (t, format) => {
  const { connection, directory } = createTestDatabase(t);
  const filePath = join(directory, "old.sqlite3");

  if (format === "版2") {
    connection.exec(`
      UPDATE student_settings SET current_term_id = 3 WHERE id = 1;
      UPDATE terms SET closed_at = '2027-07-01' WHERE term_no < 3;
      INSERT INTO enrollments (
        course_id, attempt_number, term_id, source_type, status, draft_grade,
        grade, course_name_snapshot, units_snapshot, registered_at, confirmed_at, legacy_record
      ) VALUES
        ('c005', 1, 1, 'course', 'failed', NULL, 'F', '旧情報基礎A', 1, '2027-04-01', '2027-04-01', 0),
        ('c005', 2, 2, 'course', 'failed', NULL, 'F', '旧情報基礎A', 1, '2027-07-01', '2027-07-01', 0),
        ('c001', 1, 2, 'course', 'acquired', NULL, 'S', '旧アカデミック', 2, '2027-07-01', '2027-07-01', 0),
        ('c007', 1, 3, 'course', 'enrolled', 'A', NULL, '旧情報リテラシー', 1, '2027-10-01', NULL, 0);
      INSERT INTO course_basket VALUES
        ('c001', '2027-10-01'), ('c003', '2027-10-01'), 
        ('c007', '2027-10-01'), ('c009', '2027-10-01');
    `);
    await writeDatabaseBackup(connection, filePath);
  }

  const db = new Database(filePath);
  try {
    db.exec(format === "版2" ? version2Schema : legacyFixture);
    assert.equal(db.pragma("user_version", { simple: true }), format === "版2" ? 2 : 0);
  } finally {
    db.close();
  }
  return { directory, filePath };
};

// 版3への移行と、成績・履歴・仮成績などの保持を確認する。
const checkMigrated = (format) => {
  const db = getDatabase();
  const snapshot = readPlannerSnapshot();
  assert.equal(db.pragma("user_version", { simple: true }), 3);
  assert.equal(db.pragma("foreign_keys", { simple: true }), 1);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  assert.equal(snapshot.currentTerm.termNo, 3);
  assert.equal(snapshot.currentTerm.yearLevel, 1);
  assert.equal(snapshot.currentTerm.quarter, 3);
  assert.deepEqual(snapshot.basketCourseIds, ["c009"]);
  assert.deepEqual(snapshot.gradeCorrections, []);

  const acquired = snapshot.acquiredEnrollments.find((row) => row.courseId === "c001");
  assert.ok(acquired);
  assert.equal(acquired.courseName, "旧アカデミック");
  assert.equal(acquired.units, 2);
  assert.equal(acquired.grade, "S");
  assert.equal(acquired.yearLevel, 1);
  assert.equal(acquired.quarter, 2);
  assert.deepEqual(
    snapshot.failedEnrollments.map(({ attemptNumber, yearLevel, quarter, grade, units }) =>
      [attemptNumber, yearLevel, quarter, grade, units]).sort(),
    [[1, 1, 1, "F", 1], [2, 1, 2, "F", 1]],
  );
  assert.equal(snapshot.currentEnrollments.length, 1);
  assert.equal(snapshot.currentEnrollments[0].courseId, "c007");
  assert.equal(snapshot.currentEnrollments[0].courseName, "旧情報リテラシー");
  assert.equal(snapshot.currentEnrollments[0].draftGrade, "A");
  assert.equal(calculateGpa(snapshot.gpaEntries), 2);
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, format === "版2" ? 2 : 7);

  if (format === "旧形式") {
    const retired = snapshot.acquiredEnrollments.find((row) => row.courseId === "retired-course");
    assert.ok(retired);
    assert.equal(retired.courseName, "廃止科目");
    assert.equal(retired.units, 3);
    assert.equal(retired.yearLevel, null);
    assert.equal(retired.quarter, null);
    assert.equal(snapshot.catalog.some((row) => row.id === "retired-course"), false);
    assert.equal(snapshot.acquiredEnrollments.filter((row) => row.sourceType === "qualification").length, 2);
    assert.equal(snapshot.qualificationSettings[0].enabled, true);
  }
  return snapshot;
};

for (const format of ["版2", "旧形式"]) {
  test(`${format}のバックアップを移行して復元し、原本と移行前退避を保持する`, async (t) => {
    const { directory, filePath } = await createOldDatabase(t, format);
    const original = await readFile(filePath);
    const prepared = await prepareRestoreCandidate(filePath, directory);
    try {
      assert.deepEqual(prepared.info, { version: 3, yearLevel: 1, quarter: 3 });
      assert.equal(prepared.removedBasketCourseNames.length, 3);
      assert.ok(prepared.migrationBackupPath);
      assert.deepEqual(await readFile(prepared.migrationBackupPath), original);
      await installRestoreCandidate(prepared.workingPath);
      const snapshot = checkMigrated(format);
      assert.deepEqual(await readFile(filePath), original);

      const acquired = snapshot.acquiredEnrollments.find((row) => row.courseId === "c001");
      correctGrade(acquired.id, "S", "A", "移行後の訂正");
      assert.equal(readPlannerSnapshot().gradeCorrections.length, 1);
      assert.equal(calculateGpa(readPlannerSnapshot().gpaEntries), 1.5);
    } finally {
      await prepared.discard();
    }
  });

  test(`${format}のDBを起動時に自動移行し、再起動では再移行しない`, async (t) => {
    const { directory, filePath } = await createOldDatabase(t, format);
    const original = await readFile(filePath);
    const startupDirectory = join(directory, "startup");
    await mkdir(startupDirectory);
    await copyFile(filePath, join(startupDirectory, "course-planner.sqlite3"));
    closeDatabase();

    assert.equal(await openPlannerDatabase(startupDirectory), null);
    const snapshot = checkMigrated(format);
    const backupDirectory = join(startupDirectory, "migration-backups");
    const files = await readdir(backupDirectory);
    assert.equal(files.length, 1);
    assert.deepEqual(await readFile(join(backupDirectory, files[0])), original);

    closeDatabase();
    assert.equal(await openPlannerDatabase(startupDirectory), null);
    assert.deepEqual(readPlannerSnapshot(), snapshot);
    assert.deepEqual(await readdir(backupDirectory), files);
  });
}

test("不正な旧データは移行せず、選択ファイルと現在のデータを維持する", async (t) => {
  const { directory, filePath } = await createOldDatabase(t, "旧形式");
  const before = readPlannerSnapshot();

  for (const [name, sql, message] of [
    ["grade", "UPDATE grade_drafts SET grade = 'X'", /評価が不正/],
    ["term", "UPDATE app_state SET value = '33' WHERE key = 'current_term'", /現在学期が不正/],
    ["schema", "CREATE TABLE unexpected_table (id INTEGER PRIMARY KEY)", /DB構造/],
  ]) {
    const invalidPath = join(directory, name + ".sqlite3");
    await copyFile(filePath, invalidPath);
    const db = new Database(invalidPath, { fileMustExist: true });
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
    const original = await readFile(invalidPath);
    await assert.rejects(() => prepareRestoreCandidate(invalidPath, directory), message);
    assert.deepEqual(await readFile(invalidPath), original);
    assert.deepEqual(readPlannerSnapshot(), before);
    assert.deepEqual(
      (await readdir(directory)).filter((name) => name.startsWith(".restore-")),
      [],
    );
  }
});