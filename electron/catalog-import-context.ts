import type Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { getDatabase } from "./database.js";
import { readPlannerSnapshot } from "./planner-repository.js";
import type { CatalogExistingCourse, CatalogImportContext } from "../src/types/catalog-import-preview.js";

type CourseRow = Omit<
  CatalogExistingCourse,
  "active" | "offeringsConfirmed" | "quarters" | "prerequisiteGroups"
> & {
  active: 0 | 1;
  offeringsConfirmed: 0 | 1;
};

// 設定・既存科目・現在の記録を、同じ時点のデータとしてまとめて読む。
export const readCatalogImportContext = (
  connection: Database.Database = getDatabase(),
): CatalogImportContext => {
  const read = connection.transaction(() => {
    const settings = connection.prepare<[], {
      admissionYear: number;
      faculty: string;
    }>(`
      SELECT s.admission_year AS admissionYear, r.faculty
      FROM student_settings AS s
      JOIN requirement_sets AS r ON r.id = s.requirement_set_id
      WHERE s.id = 1
    `).get();
    if (!settings) {
      throw new Error("取込先の入学年度・学部を確認できません。");
    }

    const readQuarters = connection.prepare<[string], { quarter: number }>(`
      SELECT quarter FROM course_offerings
      WHERE course_id = ? ORDER BY quarter
  `);
    const readPrerequisites = connection.prepare<[string], {
      prerequisiteId: string;
      groupNo: number;
    }>(`
      SELECT prerequisite_id AS prerequisiteId, group_no AS groupNo
      FROM course_prerequisites
      WHERE course_id = ? ORDER BY group_no, prerequisite_id
  `);
    const courses = connection.prepare<[], CourseRow>(`
      SELECT id, course_code AS courseCode, name, faculty,
        major_category AS majorCategory, subcategory AS subCategory,
        units, minimum_year AS minimumYear, method, grad_bucket AS gradBucket,
        active, offerings_confirmed AS offeringsConfirmed
      FROM courses ORDER BY id
    `).all().map((row): CatalogExistingCourse => {
      const groups = new Map<number, string[]>();
      for (const prerequisite of readPrerequisites.all(row.id)) {
        const members = groups.get(prerequisite.groupNo) ?? [];
        members.push(prerequisite.prerequisiteId);
        groups.set(prerequisite.groupNo, members);
      }

      return {
        ...row,
        active: row.active === 1,
        offeringsConfirmed: row.offeringsConfirmed === 1,
        quarters: readQuarters.all(row.id).map((item) => item.quarter),
        prerequisiteGroups: [...groups.values()],
      };
    });

    const data = { ...settings, courses, snapshot: readPlannerSnapshot(connection) };
    // 確認後のデータ変更を検出するため、内容から識別用のハッシュを作る。
    const revision = createHash("sha256").update(JSON.stringify(data)).digest("hex");
    return { ...data, revision };
  });

  return read.deferred();
};