import Database from "better-sqlite3";
import { app } from "electron";
import { randomUUID } from "node:crypto";
import { constants, existsSync, mkdirSync, renameSync } from "node:fs";
import { copyFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { openDatabase } from "./database.js";
import { prepareStartupMigration } from "./database-startup-migration.js";
import { pruneBackupHistory } from "./database-backup.js";

// DBの補助ファイルが残っていないか確認し、残っていれば切り替えを止める。
const checkSidecars = (databasePath: string): void => {
  if (["-wal", "-shm", "-journal"].some(
    (suffix) => existsSync(databasePath + suffix),
  )) {
    throw new Error("DBの補助ファイルが残っているため、移行できません。");
  }
};

// 起動時にDBの有無と版番号を調べ、新規作成・通常接続・旧版移行を振り分ける。
export const openPlannerDatabase = async (
  dataDirectory = app.getPath("userData"),
): Promise<string | null> => {
  mkdirSync(dataDirectory, { recursive: true });
  const databasePath = join(dataDirectory, "course-planner.sqlite3");

  if (!existsSync(databasePath)) {
    openDatabase(dataDirectory);
    return null;
  }
  const source = new Database(databasePath, { readonly: true, fileMustExist: true });
  let needsMigration = false;
  try {
    const version = source.pragma("user_version", { simple: true });
    const isLegacy = version === 0 && source.prepare(`
      SELECT 1 FROM sqlite_schema
      WHERE type = 'table' AND name = 'app_state'
    `).get() !== undefined;
    needsMigration = version === 2 || isLegacy;
  } finally {
    source.close();
  }

  if (!needsMigration) {
    openDatabase(dataDirectory, true);
    return null;
  }

  // 原本を退避して移行済みコピーへ切り替え、失敗時は切り戻しを試みる。
  const prepared = await prepareStartupMigration(databasePath, dataDirectory);
  const rollbackPath = join(dataDirectory, `.migration-rollback-${randomUUID()}.sqlite3`);
  const warnings: string[] = [];

  try {
    const backupPath = prepared.migrationBackupPath;
    if (!backupPath) {
      throw new Error("移行前の退避を確認できませんでした。");
    }

    await copyFile(backupPath, rollbackPath, constants.COPYFILE_EXCL);
    let replaced = false;

    try {
      prepared.releaseSource();
      checkSidecars(databasePath);
      renameSync(prepared.workingPath, databasePath);
      replaced = true;
      openDatabase(dataDirectory, true);
    } catch (cause) {
      if (replaced) {
        try {
          checkSidecars(databasePath);
          renameSync(rollbackPath, databasePath);
        } catch (rollbackCause) {
          throw new AggregateError(
            [cause, rollbackCause],
            `移行の切り戻しに失敗しました。原本の退避先は ${backupPath} です。`,
          );
        }
      }
      throw cause;
    }

    try {
      await pruneBackupHistory(backupPath, "migration");
    } catch (cause) {
      console.error("移行前の退避の整理に失敗しました。", cause);
      warnings.push("DB移行は完了しましたが、移行前の退避の整理に失敗しました。");
    }
  }
  finally {
    const cleanups = await Promise.allSettled([
      prepared.discard(),
      rm(rollbackPath, { force: true }),
    ]);
    for (const cleanup of cleanups) {
      if (cleanup.status === "rejected") {
        console.error("移行用ファイルの整理に失敗しました。", cleanup.reason);
        warnings.push("DB移行用の一時ファイルの整理に失敗しました。");
      }
    }
  }

  return warnings.join("\n") || null;
};