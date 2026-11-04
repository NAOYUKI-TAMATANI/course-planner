import type Database from "better-sqlite3";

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