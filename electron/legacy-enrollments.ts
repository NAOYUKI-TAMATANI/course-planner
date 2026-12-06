import type Database from "better-sqlite3";
import { gradeValues, type Grade } from "../src/types/planners.js";
import type { LegacyData } from "./legacy-data.js";

// 旧アプリの科目IDを、現在の科目IDへ読み替えるための対応表。
const courseAliases = new Map<string, string>([
  ["prog-practice-1", "c099"],
  ["prog-practice-2", "c100"],
  ["management-intro", "c147"],
  ["academic-literacy", "c001"],
  ["security-1", "c134"],
  ["security-2", "c135"],
  ["intro-programming", "c097"],
]);

// 旧データの文字列・整数・科目ID・評価を検査し、移行に使える形へ変換する。
export const legacyText = (value: unknown, label: string): string => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`旧データの${label}が不正です。`);
  }
  return value;
};

export const legacyInteger = (
  value: unknown,
  label: string,
  minimum = 1,
  maximum = Number.MAX_SAFE_INTEGER,
): number => {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(`旧データの${label}が不正です。`);
  }
  return value;
};

export const legacyCourseId = (value: unknown): string => {
  const id = legacyText(value, "科目ID");
  return courseAliases.get(id) ?? id;
};

const legacyGrade = (value: unknown): Grade | null => {
  if (value === null) {
    return null;
  }
  const grade = gradeValues.find((candidate) => candidate === value);
  if (!grade) {
    throw new Error("旧データの評価が不正です。");
  }
  return grade;
};

type AttemptInput = {
  courseId: unknown;
  grade: unknown;
};

// 旧形式のF履歴・取得済み・履修中の記録を、現在の形式へ変換して登録する。
export const importLegacyEnrollments = (
  connection: Database.Database,
  data: LegacyData,
  currentTermNo: number,
): void => {
  const importRows = connection.transaction(() => {
    legacyInteger(currentTermNo, "現在学期", 1, 32);

    const courses = new Map(data.courses.map((course) => [
      legacyText(course.id, "科目ID"),
      {
        name: legacyText(course.name, "科目名"),
        units: legacyInteger(course.units, "単位数"),
      },
    ]));
    const drafts = new Map(data.drafts.map((row) => [row.courseId, row.grade]));
    const attemptNumbers = new Map<string, number>();
    const readCourse = connection.prepare<[string]>(
      "SELECT id FROM courses WHERE id = ?",
    );
    const readTerm = connection.prepare<[number], { id: number }>(
      "SELECT id FROM terms WHERE term_no = ?",
    );

    const termIdFor = (value: unknown): number | null => {
      if (value === null || value === 0) {
        return null;
      }
      const term = readTerm.get(legacyInteger(value, "履修学期", 1, 32));
      if (!term) {
        throw new Error("旧データに対応する学期が見つかりません。");
      }
      return term.id;
    };

    const insert = connection.prepare(`
      INSERT INTO enrollments (
        course_id, attempt_number, term_id, source_type, source_id,
        status, draft_grade, grade, course_name_snapshot, units_snapshot,
        registered_at, confirmed_at, revoked_at, legacy_record
      )
      VALUES (
        @courseId, @attemptNumber, @termId, 'course', NULL,
        @status, @draftGrade, @grade, @courseName, @units,
        NULL, NULL, NULL, 1
      )
    `);

    // 履修回数・学期・仮成績を整え、旧科目名と単位数を保って1件ずつ登録する。
    const append = (
      row: AttemptInput,
      status: "failed" | "acquired" | "enrolled",
      termValue: unknown,
    ): void => {
      const course = courses.get(legacyText(row.courseId, "科目ID"));
      if (!course) {
        throw new Error("旧履修の科目が旧科目一覧に見つかりません。");
      }

      const courseId = legacyCourseId(row.courseId);
      if (!readCourse.get(courseId)) {
        throw new Error("移行先の科目一覧に科目が見つかりません。");
      }
      const grade = legacyGrade(row.grade);
      if (status === "acquired" && (grade === null || grade === "F")) {
        throw new Error("旧データの取得済みに評価が不正です。");
      }
      if (status === "failed" && grade !== null && grade !== "F") {
        throw new Error("旧データのF評価が不正です。");
      }

      const attemptNumber = (attemptNumbers.get(courseId) ?? 0) + 1;
      attemptNumbers.set(courseId, attemptNumber);
      const isEnrolled = status === "enrolled";
      const finalGrade = status === "failed" ? "F" : grade;

      insert.run({
        courseId,
        attemptNumber,
        termId: termIdFor(isEnrolled ? currentTermNo : termValue),
        status,
        draftGrade: isEnrolled
          ? legacyGrade(drafts.get(row.courseId) ?? row.grade)
          : null,
        grade: isEnrolled ? null : finalGrade,
        courseName: course.name,
        units: course.units,
      });
    };

    for (const row of data.history) {
      if (row.status === "failed") {
        append(row, "failed", row.attemptTerm);
      } else if (row.status !== "cancelled") {
        throw new Error("旧データの履修状態が不正です。");
      }
    }

    const statuses = new Set(["enrolled", "acquired", "failed", "cancelled"]);
    for (const row of data.enrollments) {
      if (!statuses.has(legacyText(row.status, "履歴状態"))) {
        throw new Error("旧データの履修状態が不正です。");
      }
      if (row.status === "failed") {
        append(row, "failed", row.attemptTerm);
      }
    }

    const acquired = data.enrollments
      .filter((row) => row.status === "acquired")
      .map((row, index) => ({
        row,
        order: row.acquiredOrder === null
          ? index
          : legacyInteger(row.acquiredOrder, "取得順序", 0),
      }))
      .sort((a, b) => a.order - b.order);

    for (const { row } of acquired) {
      append(row, "acquired", row.acquiredTerm ?? row.attemptTerm);
    }
    for (const row of data.enrollments) {
      if (row.status === "enrolled") {
        append(row, "enrolled", currentTermNo);
      }
    }
  });

  importRows.immediate();
};