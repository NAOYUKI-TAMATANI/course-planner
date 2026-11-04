import type Database from "better-sqlite3";
import offeringPolicy from "./data/catalog-offerings.json";

export const seedCourseOfferings = (
  connection: Database.Database
): void => {
  const importBatchId = "initial-course-offerings";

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