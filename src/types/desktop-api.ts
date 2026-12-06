import type { CorrectionGrade, Grade, PlannerSnapshot, QualificationDisableResult, AdvanceTermResult } from "./planners.js";
import type { CatalogImportContext, CatalogImportChoice } from "./catalog-import-preview.js";

// 履修登録・学期更新・復元の結果と、バックアップに関する注意を画面へ返すための型。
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

// 科目取り込みの要求データと、反映件数・更新後データ・退避先などの結果の型。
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

// 画面から呼び出せるElectron側APIの、名前・引数・戻り値を定義する。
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