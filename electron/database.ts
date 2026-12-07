import Database from "better-sqlite3";
import { app } from "electron";
import { constants, existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { createTables, SCHEMA_VERSION } from "./schema.js";
import { validateSchema } from "./schema-validation.js";
import { seedInitialData } from "./seed-data.js";
import { repairCourseNameTypo } from "./data-repairs.js";
import { randomUUID } from "node:crypto";
import { copyFile, open, rm } from "node:fs/promises";
import { writeDatabaseBackup } from "./database-backup.js";

// DB接続の復旧に失敗したことと、復元前の退避先を伝える。
export class RestoreRecoveryError extends AggregateError {
  readonly backupPath: string;

  constructor(backupPath: string, cause: unknown, rollbackCause: unknown) {
    super(
      [cause, rollbackCause],
      `DBの切り戻しに失敗しました。復元前の退避先は${backupPath}です。`,
    );
    this.name = "RestoreRecoveryError";
    this.backupPath = backupPath;
  }
}

let database: Database.Database | null = null;

// DBに接続し、版番号・構造の確認と初期データの準備を行う。
export const openDatabase = (
  dataDirectory = app.getPath("userData"),
  fileMustExist = false,
): void => {
  if (database !== null) {
    return;
  }

  mkdirSync(dataDirectory, { recursive: true });

  const databasePath = join(dataDirectory, "course-planner.sqlite3");
  const connection = new Database(databasePath, { fileMustExist });

  try {
    connection.pragma("journal_mode = WAL");
    connection.pragma("foreign_keys = ON");

    const foreignKeys = connection.pragma("foreign_keys", {
      simple: true,
    });

    if (foreignKeys !== 1) {
      throw new Error("外部キー制約を有効にできませんでした");
    }

    const storedVersion = connection.pragma("user_version", {
      simple: true,
    });

    if (storedVersion !== 0 && storedVersion !== SCHEMA_VERSION) {
      throw new Error(
        `このDBのスキーマ版(${storedVersion})には対応していません。`
      );
    }

    // DB構造の作成・検査・版番号の登録を、失敗時にまとめて取り消せる形で行う。
    const initializeSchema = connection.transaction(() => {
      if (storedVersion === 0) {
        const existingDefinition = connection
          .prepare(`
            SELECT 1
            FROM sqlite_schema
            WHERE sql IS NOT NULL
            LIMIT 1
          `)
          .get();
        if (!existingDefinition) {
          createTables(connection);
        }
      }

      validateSchema(connection);

      if (storedVersion === 0) {
        connection.pragma(`user_version = ${SCHEMA_VERSION}`);
      }
    });

    initializeSchema();

    seedInitialData(connection);
    repairCourseNameTypo(connection);

    database = connection;

    console.log("[DB] 接続先:", databasePath);
    console.log("[DB] スキーマ版:", SCHEMA_VERSION);
    console.log("[DB] スキーマ検査: OK");

  } catch (error) {
    connection.close();
    throw error;
  }
}

// DB接続を閉じ、共有している接続情報を未接続に戻す。
export const closeDatabase = (): void => {
  if (database === null) {
    return;
  }

  database.close();
  database = null;
}

// 初期化済みのDB接続を各処理へ渡し、未接続ならエラーにする。
export const getDatabase = (): Database.Database => {
  if (database === null) {
    throw new Error("DBが初期化されていません。");
  }

  return database;
};

// 復元前のDBを退避して差し替え、失敗時は元のDBへの切り戻しを試みる。
export const installRestoreCandidate = async (
  workingPath: string,
): Promise<string> => {
  const live = getDatabase();
  const databasePath = live.name;
  const dataDirectory = dirname(databasePath);
  const backupDirectory = join(dataDirectory, "restore-backups");
  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const id = randomUUID();
  const backupPath = join(backupDirectory, `before-restore-${stamp}-${id}.sqlite3`);
  const rollbackPath = join(dataDirectory, `rollback-${id}.sqlite3`);

  const stagedFile = await open(workingPath, "r+");
  let recoveryFailed = false;
  try {
    await stagedFile.sync();
  } finally {
    await stagedFile.close();
  }

  mkdirSync(backupDirectory, { recursive: true });
  await writeDatabaseBackup(live, backupPath);

  const checkSidecars = () => {
    const sidecars = ["-wal", "-shm", "-journal"];
    if (sidecars.some((suffix) => existsSync(databasePath + suffix))) {
      throw new Error("DBの補助ファイルが残っているため、切り替えできません。");
    }
  };

  try {
    await copyFile(backupPath, rollbackPath, constants.COPYFILE_EXCL);
    closeDatabase();

    let replaced = false;

    try {
      checkSidecars();
      renameSync(workingPath, databasePath);
      replaced = true;
      openDatabase(dataDirectory, true);
    } catch (cause) {
      try {
        if (replaced) {
          checkSidecars();
          renameSync(rollbackPath, databasePath);
        }
        openDatabase(dataDirectory, true);
      } catch (rollbackCause) {
        recoveryFailed = true;
        throw new RestoreRecoveryError(backupPath, cause, rollbackCause);
      }
      throw cause;
    }

    return backupPath;
  } finally {
    // 復旧できなかった場合は、切り戻し用コピーも復旧材料として残す。
    if (!recoveryFailed) {
      await rm(rollbackPath, { force: true }).catch((cause) => {
        console.error("切り戻し用ファイルの整理に失敗しました。", cause);
      });
    }
  }
};