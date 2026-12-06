import type Database from "better-sqlite3";

// 日商簿記3級以上を初回はOFFで登録し、既存のON/OFF設定を保つ。
export const seedCreditSources = (
  connection: Database.Database
): void => {
  const sourceId = "qualification-boki-3";

  connection.prepare(`
    INSERT INTO credit_sources (
      id, kind, name, enabled
    )
    VALUES (
      @id, 'qualification', '日商簿記３級以上', 0
    )
    ON CONFLICT(id) DO NOTHING
  `)
    .run({
      id: sourceId,
    });

  // 資格と、N評価で認定する対象科目を対応付ける。
  const insertSourceCourse = connection.prepare(`
    INSERT INTO credit_source_courses (
      source_id, course_id
    )
    VALUES (
      @sourceId, @courseId
    )
    ON CONFLICT(source_id, course_id) DO NOTHING
  `);

  for (const courseId of ["c149", "c150"]) {
    insertSourceCourse.run({
      sourceId,
      courseId,
    });
  }
};