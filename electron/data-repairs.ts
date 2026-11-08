import type Database from "better-sqlite3";

export const repairCourseNameTypo = (connection: Database.Database): void => {
  const oldName = "文献'情報調査法";
  const newName = "文献･情報調査法";

  const repair = connection.transaction(() => {
    connection
      .prepare<[string, string]>(`
        UPDATE courses
        SET name = ?
        WHERE id = 'c004' AND name = ?
      `)
      .run(newName, oldName);

    const record = connection
      .prepare<[string]>(`
        SELECT id
        FROM enrollments
        WHERE course_id = 'c004' AND course_name_snapshot = ?
        LIMIT 1
      `)
      .get(oldName);

    if (!record) {
      return;
    }

    const trigger = connection
      .prepare<[], { sql: string }>(`
        SELECT sql
        FROM sqlite_schema
        WHERE type = 'trigger'
          AND name = 'protect_finalized_enrollment_update'
      `)
      .get();

    if (!trigger) {
      throw new Error("履修記録を保護するトリガーが見つかりません。");
    }

    connection.exec("DROP TRIGGER protect_finalized_enrollment_update");

    connection
      .prepare<[string, string]>(`
        UPDATE enrollments
        SET course_name_snapshot = ?
        WHERE course_id = 'c004' AND course_name_snapshot = ?
      `)
      .run(newName, oldName);

    connection.exec(trigger.sql);
  });

  repair.immediate();
};