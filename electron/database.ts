import Database from "better-sqlite3";
import { app } from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createTables, SCHEMA_VERSION } from "./schema.js";
import { validateSchema } from "./schema-validation.js";
import { seedInitialData } from "./seed-data.js";
import { repairCourseNameTypo } from "./data-repairs.js";

let database: Database.Database | null = null;

export const openDatabase = (): void => {
  if (database !== null) {
    return;
  }

  const dataDirectory = app.getPath("userData");
  mkdirSync(dataDirectory, { recursive: true });

  const databasePath = join(dataDirectory, "course-planner.sqlite3");
  const connection = new Database(databasePath);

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

export const closeDatabase = (): void => {
  if (database === null) {
    return;
  }

  database.close();
  database = null;
}

export const getDatabase = (): Database.Database => {
  if (database === null) {
    throw new Error("DBが初期化されていません。");
  }

  return database;
};