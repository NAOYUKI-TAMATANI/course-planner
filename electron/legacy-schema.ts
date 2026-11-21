import type Database from "better-sqlite3";
import { validateSchema } from "./schema-validation";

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

export const validateLegacyDatabase = (
  connection: Database.Database,
): void => {
  if (connection.pragma("user_version", { simple: true }) !== 0) {
    throw new Error("版番号なしの旧DBを指定してください。");
  }

  validateSchema(connection, createLegacyTables);
}