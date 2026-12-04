import type { CatalogImportCourse } from "./catalog-import.js";
import type { PlannerSnapshot } from "./planners.js";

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