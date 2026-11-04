import type { Course } from "../src/types/course.js";
import type { PlannerSnapshot, Term } from "../src/types/planners.js";
import { getDatabase } from "./database.js";

export const readPlannerSnapshot = (): PlannerSnapshot => {
  const connection = getDatabase();

  const currentTerm = connection
    .prepare<[], Term>(`
        SELECT 
          t.id,
          t.term_no AS termNo,
          t.academic_year AS academicYear,
          t.quarter,
          t.year_level AS yearLevel,
          t.closed_at AS closedAt
        FROM student_settings AS s
        JOIN terms AS t
          ON t.id = s.current_term_id
        WHERE s.id = 1
      `)
    .get();

  if (currentTerm === undefined) {
    throw new Error("現在の学期が設定されていません。");
  }

  const catalog = connection
    .prepare<[], Course>(`
        SELECT 
          id,
          name,
          units,
          major_category AS category,
          subCategory AS subCategory,
          minimum_year AS standardYear,
          method
        FROM courses
        WHERE active = 1
        ORDER BY id
      `)
    .all();

  return {
    catalog,
    currentTerm,
  };
};