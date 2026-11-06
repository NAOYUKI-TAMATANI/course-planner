import type { Course } from "./course.js";

export type Term = {
  id: number;
  termNo: number;
  academicYear: number;
  quarter: number;
  yearLevel: number;
  closedAt: string | null;
};

export type CurrentEnrollment = {
  id: number;
  courseId: string;
  courseName: string;
  units: number;
};

export type PlannerSnapshot  = {
  catalog: Course[];
  currentTerm: Term;
  basketCourseIds: string[];
  currentEnrollments: CurrentEnrollment[];
};
