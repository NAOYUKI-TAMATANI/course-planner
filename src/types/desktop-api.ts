import type { CorrectionGrade, Grade, PlannerSnapshot, QualificationDisableResult, AdvanceTermResult } from "./planners.js";
import type { CatalogImportContext, CatalogImportChoice } from "./catalog-import-preview.js";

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

export type CatalogImportRequest = {
  bytes: Uint8Array;
  expectedRevision: string;
  choices: CatalogImportChoice[];
}

export type CatalogImportResult = {
  batchId: string;
  importedCount: number;
  excludedCount: number;
  requirementSetId: string;
  removedBasketCourseNames: string[];
  snapshot: PlannerSnapshot;
  backupPath: string;
  warning: string | null;
}

export type CoursePlannerApi = {
  readonly isDesktop: true;
  readonly getPlatform: () => Promise<string>;
  readonly getSnapshot: () => Promise<PlannerSnapshot>;
  readonly getCatalogImportContext: () => Promise<CatalogImportContext>;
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
  readonly importCatalog: (
    request: CatalogImportRequest,
  ) => Promise<CatalogImportResult>;
};