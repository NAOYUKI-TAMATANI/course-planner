import type Database from "better-sqlite3";
import catalogRows from "./data/catalog.json";

// 初期カタログのJSONから、初回利用時の科目情報をDBに登録する。
export const seedCatalog = (
  connection: Database.Database
): void => {
  const importBatchId = "initial-catalog";

  // 取り込み履歴があれば処理を省き、再起動時の二重登録を防ぐ。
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

  // 人間福祉学部の科目を除き、登録対象を絞る。
  const coursesToImport = catalogRows.filter(
    (row) => row.faculty !== "人間福祉学部"
  );

  const insertBatch = connection.prepare(`
    INSERT INTO import_batches (
      id, source_name, source_hash, imported_at,
      imported_count, excluded_count
    )
    VALUES (
      @id, @sourceName, NULL, @importedAt,
      @importedCount, @excludedCount
    )
  `);

  const insertCourse = connection.prepare(`
    INSERT INTO courses (
      id, course_code, name, faculty,
      category, major_category, subcategory,
      units, minimum_year, method, grad_bucket,
      active, offerings_confirmed, import_batch_id
    )
    VALUES (
      @id, NULL, @name, @faculty,
      @category, @majorCategory, @subcategory,
      @units, @minimumYear, @method, @gradBucket,
      1, 0, @importBatchId
    )
  `);

  insertBatch.run({
    id: importBatchId,
    sourceName: "初期カタログ catalog.json",
    importedAt: new Date().toISOString(),
    importedCount: coursesToImport.length,
    excludedCount: catalogRows.length - coursesToImport.length,
  });

  for (const row of coursesToImport) {
    insertCourse.run({
      id: row.id,
      name: row.name,
      faculty: row.faculty,
      category: `${row.chukubun} / ${row.shokubun}`,
      majorCategory: row.chukubun,
      subcategory: row.shokubun,
      units: row.credit,
      minimumYear: row.standardYear,
      method: row.method,
      gradBucket: row.grad_bucket,
      importBatchId: importBatchId,
    });
  }
};