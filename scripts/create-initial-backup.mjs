import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createTables, SCHEMA_VERSION } from "../dist-electron/electron/schema.js";
import { seedInitialData } from "../dist-electron/electron/seed-data.js";
import { readPlannerSnapshot } from "../dist-electron/electron/planner-repository.js";
import { writeDatabaseBackup } from "../dist-electron/electron/database-backup.js";

// コマンドラインで渡された保存先フォルダーを受け取る。
const selectedDirectory = process.argv[2];
if (!selectedDirectory) {
  throw new Error("バックアップの保存先フォルダーを指定してください。");
}

const directory = resolve(selectedDirectory);
await mkdir(directory, { recursive: true });
const filePath = join(directory, `course-planner-initial-${randomUUID()}.sqlite3`);
// メモリ上に初期状態のDBを作り、新しいバックアップとして保存する。
const connection = new Database(":memory:");

try {
  connection.pragma("foreign_keys = ON");
  createTables(connection);
  seedInitialData(connection);
  connection.pragma(`user_version = ${SCHEMA_VERSION}`);

  await writeDatabaseBackup(connection, filePath);
  const snapshot = readPlannerSnapshot(connection);

  console.log("初期バックアップを作成しました。");
  console.log("保存先:", filePath);
  console.table([{
    学期: `${snapshot.currentTerm.yearLevel}年次 / Q${snapshot.currentTerm.quarter}`,
    科目数: snapshot.catalog.length,
    履修中: snapshot.currentEnrollments.length,
    取得済み: snapshot.acquiredEnrollments.length,
    カゴ: snapshot.basketCourseIds.length,
  }]);
} finally {
  connection.close();
}