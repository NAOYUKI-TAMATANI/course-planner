import Database from "better-sqlite3";
import { app } from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createTables, SCHEMA_VERSION } from "./schema.js";
import { validateSchema } from "./schema-validation.js";
import { seedInitialData } from "./seed-data.js";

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

    const studentSettings = connection
      .prepare(`
        SELECT *
        FROM student_settings
        WHERE id = 1
      `)
      .get();

    const requirementSets = connection
      .prepare(`
        SELECT id, name, total_units, provisional
        FROM requirement_sets
        ORDER BY id
        `)
      .all();

    const initialTerms = connection
      .prepare(`
        SELECT term_no, academic_year, quarter, year_level
        FROM terms
        ORDER BY term_no
      `)
      .all();

    const schemaVersion = connection.pragma("user_version", {
      simple: true,
    });

    const tables = connection
      .prepare(`
        SELECT name
        FROM sqlite_schema
        WHERE type = 'table'
          AND name NOT LIKE 'sqlite_%'
        ORDER BY name
      `)
      .all();

    const indexes = connection
      .prepare(`
        SELECT name, tbl_name
        FROM sqlite_schema
        WHERE type = 'index'
          AND sql IS NOT NULL
        ORDER BY name
        `)
      .all();

    const triggers = connection
      .prepare(`
        SELECT name, tbl_name
        FROM sqlite_schema
        WHERE type = 'trigger'
        ORDER BY name
          `)
      .all();

    database = connection;

    console.log("[DB] 接続先：", databasePath);
    console.log("[DB] 外部キー", foreignKeys);
    console.log("[DB] スキーマ版", schemaVersion);
    console.log("[DB] テーブル", tables);
    console.log("[DB] 索引一覧：", indexes);
    console.log("[DB] トリガー一覧：", triggers);
    console.log("[DB] 対応スキーマ版", SCHEMA_VERSION);
    console.log("[DB] スキーマ検査: OK");
    console.log("[DB] 学期数：", initialTerms.length);
    console.log("[DB] 先頭学期：", initialTerms[0]);
    console.log("[DB] 卒業要件版", requirementSets);
    console.log(
      "[DB] 最終学期：",
      initialTerms[initialTerms.length - 1]
    );
    console.log("[DB] 学生設定", studentSettings);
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