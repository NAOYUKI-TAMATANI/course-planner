import type { CatalogImportCourse } from "./catalog-import.js";
import type { PlannerSnapshot } from "./planners.js";

// 照合に使う既存科目と、確認時点のアプリの状態。
export type CatalogExistingCourse = Omit<CatalogImportCourse, "importKey"> & {
  id: string;
};

export type CatalogImportContext = {
  revision: string;
  admissionYear: number;
  faculty: string;
  courses: CatalogExistingCourse[];
  snapshot: PlannerSnapshot;
};

// 既存科目との照合候補と、ユーザーが選んだ対応方法。
export type CatalogImportMatch = {
  importKey: string;
  kind: "code" | "name" | "none";
  candidateIds: string[];
};

export type CatalogImportChoice = {
  importKey: string;
  action: "existing" | "new" | "skip";
  courseId: string | null;
};

// 反映前に表示する各科目の変更内容・処理状態と、エラーの一覧。
export type CatalogImportPreviewRow = {
  importKey: string;
  targetCourseId: string | null;
  status: "pending" | "new" | "update" | "unchanged" | "skip";
  changes: string[];
};

export type CatalogImportPreview = {
  rows: CatalogImportPreviewRow[];
  errors: string[];
};