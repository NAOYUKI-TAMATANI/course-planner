import type Database from "better-sqlite3";
import { validateLegacyDatabase } from "./legacy-schema.js";

type LegacyCourse = {
  id: unknown;
  name: unknown;
  units: unknown;
  year: unknown;
};

type LegacyEnrollment = {
  courseId: unknown;
  status: unknown;
  grade: unknown;
  acquiredTerm: unknown;
  attemptTerm: unknown;
  acquiredOrder: unknown;
};

type LegacyDraft = {
  courseId: unknown;
  grade: unknown;
};

type LegacyHistory = {
  id: unknown;
  courseId: unknown;
  status: unknown;
  grade: unknown;
  attemptTerm: unknown;
};

type LegacySetting = {
  key: unknown;
  value: unknown;
};

export type LegacyData = {
  courses: LegacyCourse[];
  enrollments: LegacyEnrollment[];
  drafts: LegacyDraft[];
  history: LegacyHistory[];
  settings: LegacySetting[];
};

export const readLegacyData = (
  connection: Database.Database,
): LegacyData => {
  const read = connection.transaction(() => {
    validateLegacyDatabase(connection);

    const courses = connection
      .prepare<[], LegacyCourse>(`
        SELECT id, name, units, year
        FROM courses
        ORDER BY rowid
      `)
      .all();

    const enrollments = connection
      .prepare<[], LegacyEnrollment>(`
        SELECT 
          course_id AS courseId,
          status,
          grade,
          acquired_term AS acquiredTerm,
          attempt_term AS attemptTerm,
          acquired_order AS acquiredOrder
        FROM enrollments
        ORDER BY rowid
      `)
      .all();

    const drafts = connection
      .prepare<[], LegacyDraft>(`
        SELECT course_id AS courseId, grade
        FROM grade_drafts
        ORDER BY rowid
      `)
      .all();

    const history = connection
      .prepare<[], LegacyHistory>(`
        SELECT id, course_id AS courseId, status, grade,
          attempt_term AS attemptTerm
        FROM enrollment_history
        ORDER BY id
      `)
      .all();

    const settings = connection
      .prepare<[], LegacySetting>(`
        SELECT key, value
        FROM app_state
        ORDER BY rowid
      `)
      .all();

      return { courses, enrollments, drafts, history, settings };
  });

  return read();
};