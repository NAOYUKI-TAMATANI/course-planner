import type Database from "better-sqlite3";
import offeringPolicy from "./data/catalog-offerings.json";

// 初期データの開講Qを登録し、科目の開講情報を確認済みとして扱う。
export const seedCourseOfferings = (
  connection: Database.Database
): void => {
  const importBatchId = "initial-course-offerings";

  // 取り込み済みの場合は処理を省き、再起動時の重複登録を防ぐ。
  const existingBatch = connection
    .prepare(`
      SELECT id
      FROM import_batches
      WHERE id = @id
    `)
    .get({
      id: importBatchId
    });

  if (existingBatch) {
    return;
  }

  const offerings = Object.entries(offeringPolicy);

  const insertOffering = connection.prepare(`
    INSERT INTO course_offerings (
      course_id, quarter
    )
    VALUES (
      @courseId, @quarter
    )
  `);

  const markOfferingsConfirmed = connection.prepare(`
    UPDATE courses
    SET offerings_confirmed = 1
    WHERE id = @courseId
    `);

  // 各科目の開講Qを1件ずつ保存し、開講Qが空の場合はエラーにする。
  for (const [courseId, quarters] of offerings) {
    if (quarters.length === 0) {
      throw new Error(`${courseId}の開講Qが未設定です。`);
    }

    for (const quarter of quarters) {
      insertOffering.run({
        courseId: courseId,
        quarter: quarter,
      });
    }

    markOfferingsConfirmed.run({
      courseId: courseId,
    });
  }

  connection
    .prepare(`
      INSERT INTO import_batches (
        id, source_name, source_hash, imported_at,
        imported_count, excluded_count
      )
      VALUES (
        @id, @sourceName, NULL, @importedAt,
        @importedCount, 0
      )
    `)
    .run({
      id: importBatchId,
      sourceName: "初期開講Q catalog-offerings.json",
      importedAt: new Date().toISOString(),
      importedCount: offerings.length,
    });
};