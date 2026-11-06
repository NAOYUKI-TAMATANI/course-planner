import type { Course } from "./course.js";

export type Term = {
  id: number;
  termNo: number;
  academicYear: number;
  quarter: number;
  yearLevel: number;
  closedAt: string | null;
};

export const gradeValues = ["S" , "A" , "B" , "C" , "N" , "F"] as const;
export type Grade = (typeof gradeValues)[number];

export type CurrentEnrollment = {
  id: number;
  courseId: string;
  courseName: string;
  units: number;
  draftGrade: Grade | null;
};

export type PlannerSnapshot  = {
  catalog: Course[];
  currentTerm: Term;
  basketCourseIds: string[];
  currentEnrollments: CurrentEnrollment[];
};
