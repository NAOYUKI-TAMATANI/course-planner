import type Database from "better-sqlite3";
import { validateSchema } from "./schema-validation";

// 旧形式DBの構造を再現し、検査用の見本を作成する。
export const createLegacyTables = (connection: Database.Database): void => {
  connection.exec(`
    CREATE TABLE courses (
      id TEXT PRIMARY KEY,
      name TEXT,
      units INTEGER,
      year INTEGER
    );

    CREATE TABLE enrollments (
      course_id TEXT PRIMARY KEY,
      status TEXT,
      grade TEXT,
      acquired_term INTEGER,
      attempt_term INTEGER,
      acquired_order INTEGER
    );

    CREATE TABLE grade_drafts (
      course_id TEXT,
      grade TEXT
    );

    CREATE TABLE app_state (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE enrollment_history (
      id INTEGER PRIMARY KEY,
      course_id TEXT,
      status TEXT,
      grade TEXT,
      attempt_term INTEGER
    );
  `);
};

// 版番号0を確認し、旧形式の構造とDBの整合性を検査する。
export const validateLegacyDatabase = (
  connection: Database.Database,
): void => {
  if (connection.pragma("user_version", { simple: true }) !== 0) {
    throw new Error("版番号なしの旧DBを指定してください。");
  }

  validateSchema(connection, createLegacyTables);
}