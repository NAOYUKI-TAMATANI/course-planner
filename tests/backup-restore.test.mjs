import assert from "node:assert/strict";
import fs, { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { getDatabase, installRestoreCandidate, RestoreRecoveryError } from "../dist-electron/electron/database.js";
import {
  isManagedBackupPath, pruneBackupHistory, writeAutomaticBackup, writeDatabaseBackup
} from "../dist-electron/electron/database-backup.js";
import { prepareRestoreCandidate } from "../dist-electron/electron/database-restore.js";
import {
  addCourseToBasket, registerBasketCourses, saveDraftGrade, advanceTerm, correctGrade, enableQualification, disableQualification, readPlannerSnapshot,
} from "../dist-electron/electron/planner-repository.js";
import { createTestDatabase } from "./helpers/database.mjs";

// バックアップを読み取り専用で開き、形式を確認して保存内容を返す。
const readBackup = (filePath) => {
  const db = new Database(filePath, { readonly: true, fileMustExist: true });
  try {
    assert.equal(db.pragma("user_version", { simple: true }), 3);
    assert.equal(db.pragma("journal_mode", { simple: true }), "delete");
    return readPlannerSnapshot(db);
  } finally {
    db.close();
  }
};

const register = (...courseIds) => {
  for (const courseId of courseIds) addCourseToBasket(courseId);
  assert.equal(registerBasketCourses(), courseIds.length);
  return readPlannerSnapshot().currentEnrollments;
};

test("WALの最新データを単独ファイルに保存し、保存後の変更と独立して保持する", async (t) => {
  const { connection, directory } = createTestDatabase(t);
  const enrollments = register("c001", "c004");
  for (const row of enrollments) {
    saveDraftGrade(row.id, row.courseId === "c001" ? "S" : "F");
  }
  advanceTerm();
  correctGrade(enrollments.find((row) => row.courseId === "c001").id, "S", "A", "確認");
  enableQualification("qualification-boki-3");
  disableQualification("qualification-boki-3");
  enableQualification("qualification-boki-3");
  const [draft] = register("c009");
  saveDraftGrade(draft.id, "B");
  addCourseToBasket("c010");
  const expected = readPlannerSnapshot();
  const filePath = join(directory, "saved.sqlite3");

  assert.equal(connection.pragma("journal_mode", { simple: true }), "wal");
  await writeDatabaseBackup(connection, filePath);
  saveDraftGrade(draft.id, "C");

  assert.notDeepEqual(readPlannerSnapshot(), expected);
  assert.deepEqual(readBackup(filePath), expected);
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    assert.equal(existsSync(filePath + suffix), false);
  }
});

test("復元準備をキャンセルでき、復元時は元データを退避して保存時の状態に戻す", async (t) => {
  const { connection, directory } = createTestDatabase(t);
  const [draft] = register("c001");
  saveDraftGrade(draft.id, "S");
  addCourseToBasket("c004");
  const expected = readPlannerSnapshot();
  const filePath = join(directory, "saved.sqlite3");
  await writeDatabaseBackup(connection, filePath);
  const originalFile = await readFile(filePath);

  saveDraftGrade(draft.id, "B");
  assert.equal(registerBasketCourses(), 1);
  const before = readPlannerSnapshot();
  const canceled = await prepareRestoreCandidate(filePath, directory);
  assert.deepEqual(canceled.info, { version: 3, yearLevel: 1, quarter: 1 });
  assert.deepEqual(readPlannerSnapshot(), before);
  await canceled.discard();
  assert.equal(existsSync(canceled.workingPath), false);
  assert.deepEqual(readPlannerSnapshot(), before);
  const prepared = await prepareRestoreCandidate(filePath, directory);

  try {
    const backupPath = await installRestoreCandidate(prepared.workingPath);
    assert.deepEqual(readPlannerSnapshot(), expected);
    assert.deepEqual(readBackup(backupPath), before);
    assert.deepEqual(await readFile(filePath), originalFile);
  } finally {
    await prepared.discard();
  }
});

test("不正ファイル・未対応版・構造違い・外部キー不整合・補助ファイルを拒否する", async (t) => {
  const { connection, directory } = createTestDatabase(t);
  addCourseToBasket("c001");
  const before = readPlannerSnapshot();
  const basePath = join(directory, "base.sqlite3");
  await writeDatabaseBackup(connection, basePath);

  // 復元拒否後も選択ファイルと現在のデータが変わらず、一時ファイルも残らないことを確認する。
  const reject = async (filePath, message) => {
    const original = await readFile(filePath);
    await assert.rejects(() => prepareRestoreCandidate(filePath, directory), message);
    assert.deepEqual(await readFile(filePath), original);
    assert.deepEqual(readPlannerSnapshot(), before);
    assert.deepEqual(
      (await readdir(directory)).filter((name) => name.startsWith(".restore-")),
      [],
    );
  };

  for (const [name, sql, message] of [
    ["version", "PRAGMA user_version = 999", /スキーマ版/],
    ["schema", "CREATE TABLE unexpected_table (id INTEGER PRIMARY KEY)", /DB構造/],
    ["foreign", "PRAGMA foreign_keys = OFF; UPDATE student_settings SET current_term_id = 999 WHERE id = 1", /外部キー/],
  ]) {
    const filePath = join(directory, name + ".sqlite3");
    await copyFile(basePath, filePath);
    const db = new Database(filePath, { fileMustExist: true });
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
    await reject(filePath, message);
  }
  const textPath = join(directory, "text.sqlite3");
  await writeFile(textPath, "not a database");
  await reject(textPath, /not a database/);
  const sidecarPath = join(directory, "sidecar.sqlite3");
  await copyFile(basePath, sidecarPath);
  await writeFile(sidecarPath + "-wal", "");
  await reject(sidecarPath, /補助ファイル/);
});

test("差し替え後の再接続に失敗しても元のDBへ切り戻せる", async (t) => {
  const { connection, directory } = createTestDatabase(t);
  const [draft] = register("c001");
  saveDraftGrade(draft.id, "A");
  const filePath = join(directory, "saved.sqlite3");
  await writeDatabaseBackup(connection, filePath);
  saveDraftGrade(draft.id, "B");
  const before = readPlannerSnapshot();
  const prepared = await prepareRestoreCandidate(filePath, directory);

  try {
    await writeFile(prepared.workingPath, "not a database");
    await assert.rejects(() => installRestoreCandidate(prepared.workingPath), /not a database/);
    assert.deepEqual(readPlannerSnapshot(), before);
    assert.equal(getDatabase().open, true);
  } finally {
    await prepared.discard();
  }
  assert.deepEqual(
    (await readdir(directory)).filter((name) => name.startsWith("rollback-")),
    [],
  );
});

test("使用中のDB・WAL・SHMへのバックアップ保存を拒否する", async (t) => {
  const { connection } = createTestDatabase(t);
  addCourseToBasket("c001");
  const before = readPlannerSnapshot();
  for (const suffix of ["", "-wal", "-shm"]) {
    assert.equal(existsSync(connection.name + suffix), true);
    await assert.rejects(
      () => writeDatabaseBackup(connection, connection.name + suffix),
      /使用中のDBや補助ファイル/,
    );
    assert.deepEqual(readPlannerSnapshot(), before);
  }
});

test("自動バックアップを2世代に整理し、最新の保存内容と手動ファイルを残す", async (t) => {
  const { connection, directory } = createTestDatabase(t);
  const autoDirectory = join(directory, "auto-backups");
  await mkdir(autoDirectory);
  const manualPath = join(autoDirectory, "manual.sqlite3");
  await writeFile(manualPath, "keep");

  for (const courseId of ["c001", "c004", "c009"]) {
    addCourseToBasket(courseId);
    await writeAutomaticBackup(connection, autoDirectory);
  }
  const files = (await readdir(autoDirectory)).filter((name) => name.startsWith("auto-"));
  assert.equal(files.length, 2);
  const saved = files.map((name) => readBackup(join(autoDirectory, name)));
  assert.ok(saved.some((snapshot) =>
    snapshot.basketCourseIds.join(",") === "c001,c004,c009"));
  assert.equal(await readFile(manualPath, "utf8"), "keep");
});

test("自動・復元前・移行前の履歴は日時で2世代に整理し、管理対象の保存先を識別する", async (t) => {
  const { directory } = createTestDatabase(t);
  const id = "00000000-0000-4000-8000-000000000001";
  const stamps = ["20270101T000000000Z", "20270102T000000000Z", "20270103T000000000Z"];

  for (const kind of ["auto", "restore", "migration"]) {
    const historyDirectory = join(directory, kind + "-backups");
    await mkdir(historyDirectory);
    const names = stamps.map((stamp, index) => {
      const prefix = kind === "migration"
        ? ["before-v2", "before-v0", "before-v2"][index]
        : kind === "restore" ? "before-restore" : "auto";
      return prefix + "-" + stamp + "-" + id + ".sqlite3";
    });
    for (const name of [...names, "manual.sqlite3"]) {
      await writeFile(join(historyDirectory, name), "keep");
    }
    const latestPath = join(historyDirectory, names[2]);
    await pruneBackupHistory(latestPath, kind);
    assert.deepEqual(
      (await readdir(historyDirectory)).sort(),
      [names[1], names[2], "manual.sqlite3"].sort(),
    );
    assert.equal(isManagedBackupPath(latestPath, directory), true);
    assert.equal(isManagedBackupPath(join(historyDirectory, "manual.sqlite3"), directory), false);
    const outsidePath = join(directory, names[2]);
    await writeFile(outsidePath, "keep");
    assert.equal(isManagedBackupPath(outsidePath, directory), false);
  }
});

test("切り戻しにも失敗した場合は専用エラーで退避先を返し、復旧用ファイルを残す", async (t) => {
  const { connection, directory } = createTestDatabase(t);
  addCourseToBasket("c001");
  const before = readPlannerSnapshot();
  const filePath = join(directory, "saved.sqlite3");
  await writeDatabaseBackup(connection, filePath);
  const prepared = await prepareRestoreCandidate(filePath, directory);

  // テスト用DBの切り戻しだけを意図的に失敗させる。
  const originalRename = fs.renameSync;
  t.mock.method(fs, "renameSync", (source, destination) => {
    assert.equal(dirname(resolve(source)), resolve(directory));
    assert.equal(dirname(resolve(destination)), resolve(directory));
    if (basename(source).startsWith("rollback-")) {
      throw new Error("test rollback failure");
    }
    return originalRename(source, destination);
  });

  let failure;
  try {
    await writeFile(prepared.workingPath, "not a database");
    await assert.rejects(
      () => installRestoreCandidate(prepared.workingPath),
      (cause) => {
        assert.ok(cause instanceof RestoreRecoveryError);
        assert.equal(cause.errors.length, 2);
        assert.match(cause.errors[1].message, /test rollback failure/);
        failure = cause;
        return true;
      },
    );

    assert.throws(() => getDatabase(), /DBが初期化されていません/);
    assert.deepEqual(readBackup(failure.backupPath), before);

    const rollbackFiles = (await readdir(directory))
      .filter((name) => name.startsWith("rollback-"));
    assert.equal(rollbackFiles.length, 1);
    assert.deepEqual(readBackup(join(directory, rollbackFiles[0])), before);
  } finally {
    await prepared.discard();
  }
});