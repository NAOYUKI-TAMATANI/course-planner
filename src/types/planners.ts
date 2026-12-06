import type { Course, CourseOffering, CoursePrerequisite } from "./course.js";

// 学期番号・年度・年次・Q・確定状態を表す型。
export type Term = {
  id: number;
  termNo: number;
  academicYear: number;
  quarter: number;
  yearLevel: number;
  closedAt: string | null;
};

// 成績評価と、GPA計算・履修状況・成績訂正に使う情報の型。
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

// 卒業要件の設定・対象科目・取得単位の進捗を表す型。
export type GraduationRequirementSet = {
  id: string;
  name: string
  totalUnits: number;
  provisional: 0 | 1;
};

// 資格認定の設定・履歴と、認定取消や学期更新の結果を表す型。
export type GraduationRequirement = {
  id: string;
  ruleKey: string
  majorLabel: string;
  categoryLabel: string;
  requiredUnits: number;
  note: string;
  badge: string;
  kind: "total" | "category" | "core" | "field" | "free";
  parentId: string | null;
  displayRow: 0 | 1;
};

export type GraduationRequirementCourse = {
  requirementId: string;
  courseId: string;
  courseName: string;
};

export type GraduationRequirements = {
  requirementSet: GraduationRequirementSet;
  requirements: GraduationRequirement[];
  requirementCourses: GraduationRequirementCourse[];
};

export type GraduationProgress = {
  totalEarnedUnits: number;
  earnedUnitsByRequirementId: Record<string, number>;
};

export type QualificationCourse = {
  courseId: string;
  courseName: string;
  units: number;
};

export type QualificationSetting = {
  id: string;
  name: string;
  enabled: boolean;
  courses: QualificationCourse[];
};

export type QualificationDisableResult = {
  revokedCourseNames: string[];
  removedBasketCourseNames: string[];
};

export type AdvanceTermResult = {
  removedCourseNames: string[];
  grantedCourseNames: string[];
};

export type QualificationRevocation = {
  id: number;
  courseName: string;
  qualificationName: string;
  confirmedAt: string | null;
  revokedAt: string;
};

// 科目・学期・履修・成績・卒業要件など、画面へ渡すデータ一式をまとめる型。
export type PlannerSnapshot = {
  graduationRequirements: GraduationRequirements;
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
  graduationProgress: GraduationProgress;
  qualificationSettings: QualificationSetting[];
  qualificationRevocations: QualificationRevocation[];
};

