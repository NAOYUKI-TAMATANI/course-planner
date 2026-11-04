import type { Course } from "./course.js";

export type Term = {
  id: number;
  termNo: number;
  academicYear: number;
  quarter: number;
  yearLevel: number;
  closedAt: string | null;
};

export type PlannerSnapshot  = {
  catalog: Course[];
  currentTerm: Term;
};