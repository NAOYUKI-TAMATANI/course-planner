import type { CorrectionGrade, Grade, PlannerSnapshot, QualificationDisableResult, AdvanceTermResult } from "./planners.js";

export type BasketRegistrationResult = {
  registeredCount: number;
  backupWarning: string | null;
}

export type AdvanceTermResponse = AdvanceTermResult & {
  backupWarning: string | null;
};

export type RestoreBackupResult = {
  snapshot: PlannerSnapshot;
  backupPath: string;
  removedBasketCourseNames: string[];
  warning: string | null;
}

export type CoursePlannerApi = {
  readonly isDesktop: true;
  readonly getPlatform: () => Promise<string>;
  readonly getSnapshot: () => Promise<PlannerSnapshot>;
  readonly saveBackup: () => Promise<string | null>;
  readonly restoreBackup: () => Promise<RestoreBackupResult | null>;
  readonly enableQualification: (sourceId: string) => Promise<string[]>;
  readonly disableQualification: (sourceId: string) => Promise<QualificationDisableResult>;
  readonly addToBasket: (courseId: string) => Promise<void>;
  readonly removeFromBasket: (courseId: string) => Promise<void>;
  readonly clearBasket: () => Promise<void>;
  readonly registerBasket: () => Promise<BasketRegistrationResult>;
  readonly cancelEnrollment: (enrollmentId: number) => Promise<string[]>;
  readonly saveDraftGrade: (enrollmentId: number, grade: Grade) => Promise<void>;
  readonly advanceTerm: () => Promise<AdvanceTermResponse>;
  readonly correctGrade: (
    enrollmentId: number,
    previousGrade: CorrectionGrade,
    correctedGrade: CorrectionGrade,
    reason: string,
  ) => Promise<void>;
};