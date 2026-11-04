import type Database from "better-sqlite3";
import catalogRows from "./data/catalog.json";

export const seedCoursePrerequisites = (
  connection: Database.Database
): void => {
  const importBatchId = "initial-course-prerequisites";

  const existingBatch = connection
    .prepare(`
      SELECT id
      From import_batches
      WHERE id = @id
    `)
    .get({
      id: importBatchId,
    });

  if (existingBatch) {
    return;
  }

  const importableRows = catalogRows.filter(
    (row) => row.faculty !== "人間福祉学部"
  );

  const courseWithPrerequisites = importableRows.filter(
    (row) => row.prerequisites.length > 0
  );

  const insertPrerequisite = connection.prepare(`
    INSERT INTO course_prerequisites (
      course_id, prerequisite_id, group_no
    )
    VALUES (
      @courseId, @prerequisiteId, @groupNo
    )
  `);

  for (const row of courseWithPrerequisites) {
    for (let index = 0; index < row.prerequisites.length; index++) {
      insertPrerequisite.run({
        courseId: row.id,
        prerequisiteId: row.prerequisites[index],
        groupNo: index + 1,
      });
    }
  }

  connection
    .prepare(`
      INSERT INTO import_batches (
        id, source_name, source_hash, imported_at,
        imported_count, excluded_count
      )
      VALUES (
        @id, @sourceName, NULL, @importedAt,
        @importedCount, @excludedCount
      )
    `)
    .run({
      id: importBatchId,
      sourceName: "初期前提科目 catalog.json",
      importedAt: new Date().toISOString(),
      importedCount: courseWithPrerequisites.length,
      excludedCount: catalogRows.length - importableRows.length,
    });
};


