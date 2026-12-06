import type Database from "better-sqlite3";
import { createTables, SCHEMA_VERSION } from "./schema.js"
import { seedInitialData } from "./seed-data.js";
import { validateSchema } from "./schema-validation.js";
import { readLegacyData } from "./legacy-data.js";
import { importLegacyEnrollments, legacyCourseId, legacyInteger, legacyText } from "./legacy-enrollments.js";
import { cleanRestoredBasket, grantEnabledQualificationCredits } from "./planner-repository.js";

// 作業用DBを現行形式へ再構築し、旧データの履修・設定・カゴを引き継ぐ。
export const migrateLegacyToV3 = (
  workingCopy: Database.Database,
): string[] => {
  const data = readLegacyData(workingCopy);
  const settings = new Map(data.settings.map((row) => [
    legacyText(row.key, "設定キー"),
    row.value,
  ]));
  const currentTermNo = legacyInteger(
    Number(settings.get("current_term") ?? 1), "現在学期", 1, 32,
  );
  const qualification = legacyText(
    settings.get("qualification_enabled") ?? "0", "資格認定",
  );
  if (qualification !== "0" && qualification !== "1") {
    throw new Error("旧データの資格設定が不正です。");
  }

  const selected: unknown = JSON.parse(
    legacyText(settings.get("selected_ids") ?? "[]", "カゴ設定"),
  );
  if (!Array.isArray(selected)) {
    throw new Error("旧データのカゴ設定が配列になっていません。");
  }
  const selectedIds = [...new Set(selected.map(legacyCourseId))];

  // テーブル再構築のため外部キー制約を一時停止し、処理終了時に有効へ戻す。
  workingCopy.pragma("foreign_keys = OFF");
  if (workingCopy.pragma("foreign_keys", { simple: true }) !== 0) {
    throw new Error("テーブル再構築の準備に失敗しました。");
  }

  try {
    // 構造とデータの移行を一括で行い、検査後に版番号を更新する。
    const migrate = workingCopy.transaction(() => {
      workingCopy.exec(`
        DROP TABLE enrollment_history;
        DROP TABLE grade_drafts;
        DROP TABLE enrollments;
        DROP TABLE app_state;
        DROP TABLE courses;
      `);

      createTables(workingCopy);
      seedInitialData(workingCopy);

      const insertCourse = workingCopy.prepare(`
        INSERT INTO courses (
          id, course_code, name, faculty, category, major_category,
          subcategory, units, minimum_year, method, grad_bucket,
          active, offerings_confirmed, import_batch_id
        )
        VALUES (
          @id, NULL, @name, '', '', '', '',
          @units, @year, '', '', 0, 0, NULL
        )
        ON CONFLICT(id) DO NOTHING
      `);

      for (const course of data.courses) {
        insertCourse.run({
          id: legacyCourseId(course.id),
          name: legacyText(course.name, "科目名"),
          units: legacyInteger(course.units, "単位数"),
          year: course.year === null || course.year === 0
            ? 1
            : legacyInteger(course.year, "標準年次", 1, 8),
        });
      }

      workingCopy.prepare<[number]>(`
        UPDATE student_settings
        SET current_term_id = (SELECT id FROM terms WHERE term_no = ?)
        WHERE id = 1
      `).run(currentTermNo);

      importLegacyEnrollments(workingCopy, data, currentTermNo);

      workingCopy.prepare<[number]>(`
        UPDATE credit_sources
        SET enabled = ?
        WHERE id = 'qualification-boki-3' AND kind = 'qualification'
      `).run(qualification === "1" ? 1 : 0);
      grantEnabledQualificationCredits(workingCopy);

      const addToBasket = workingCopy.prepare<[string, string]>(`
        INSERT INTO course_basket (course_id, added_at)
        VALUES (?, ?)
        ON CONFLICT(course_id) DO NOTHING
      `);
      const now = new Date().toISOString();
      for (const courseId of selectedIds) {
        addToBasket.run(courseId, now);
      }

      const removedBasketCourseNames = cleanRestoredBasket(workingCopy);
      validateSchema(workingCopy);
      workingCopy.pragma(`user_version = ${SCHEMA_VERSION}`);
      return removedBasketCourseNames;
    });

    return migrate.immediate();
  } finally {
    workingCopy.pragma("foreign_keys = ON");
    if (workingCopy.pragma("foreign_keys", { simple: true }) !== 1) {
      throw new Error("移行後に外部キー制約を有効にできませんでした。");
    }
  }
};