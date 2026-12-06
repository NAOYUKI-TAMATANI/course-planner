import type Database from "better-sqlite3";
import catalogRows from "./data/catalog.json";

// 初期カタログにある、履修対象と前提科目の対応をDBへ登録する。
export const seedCoursePrerequisites = (
  connection: Database.Database
): void => {
  const importBatchId = "initial-course-prerequisites";

  // 取り込み済みの場合は処理を省き、前提科目の重複登録を防ぐ。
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

  // 前提科目ごとにグループ番号を分け、「すべて取得が必要」の条件として登録する。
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


