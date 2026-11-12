import type { Course, CourseOffering, CoursePrerequisite } from "./course.js";

export type Term = {
  id: number;
  termNo: number;
  academicYear: number;
  quarter: number;
  yearLevel: number;
  closedAt: string | null;
};

export const gradeValues = ["S", "A", "B", "C", "N", "F"] as const;
export type Grade = (typeof gradeValues)[number];
export type CorrectionGrade = Exclude<Grade, "F">;
export type GpaEntry = {
  grade: Grade;
  units: number;
}

export type CurrentEnrollment = {
  id: number;
  courseId: string;
  courseName: string;
  units: number;
  draftGrade: Grade | null;
};

export type AcquiredEnrollment = {
  id: number;
  courseId: string;
  courseName: string;
  units: number;
  grade: CorrectionGrade;
  sourceType: "course" | "qualification" | "transfer" | "other";
  yearLevel: number | null;
  quarter: number | null;
};

export type FailedEnrollment = {
  id: number;
  courseId: string;
  courseName: string;
  units: number;
  grade: "F";
  attemptNumber: number;
  yearLevel: number | null;
  quarter: number | null;
};

export type GradeCorrection = {
  id: number;
  enrollmentId: number
  courseName: string;
  previousGrade: CorrectionGrade;
  correctedGrade: CorrectionGrade;
  reason: string;
  correctedAt: string;
  yearLevel: number | null;
  quarter: number | null;
};

export type PlannerSnapshot = {
  catalog: Course[];
  courseOfferings: CourseOffering[];
  coursePrerequisites: CoursePrerequisite[];
  currentTerm: Term;
  basketCourseIds: string[];
  currentEnrollments: CurrentEnrollment[];
  acquiredEnrollments: AcquiredEnrollment[];
  gpaEntries: GpaEntry[];
  failedEnrollments: FailedEnrollment[];
  gradeCorrections: GradeCorrection[];
};