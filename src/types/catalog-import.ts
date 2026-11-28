import type { GraduationRequirement } from "./planners.js";

export type CatalogImportCourse = {
  importKey: string;
  courseCode: string | null;
  name: string;
  faculty: string;
  majorCategory: string;
  subCategory: string;
  units: number;
  minimumYear: number;
  method: string;
  gradBucket: string;
  active: boolean;
  offeringsConfirmed: boolean;
  quarters: number[];
  prerequisiteGroups: string[][];
};

export type CatalogImportRule = {
  ruleKey: string;
  majorLabel: string;
  categoryLabel: string;
  requiredUnits: number;
  note: string;
  badge: string;
  kind: GraduationRequirement["kind"];
  parentRuleKey: string | null;
  displayRow: boolean;
  courseKeys: string[];
};

export type CatalogImportRequirementSet = {
  name: string;
  totalUnits: number;
  sourceTitle: string;
  provisional: boolean;
  rules: CatalogImportRule[];
};

export type CatalogImportDocument = {
  formatVersion: 1;
  sourceName: string;
  admissionYear: number;
  faculty: string;
  courses: CatalogImportCourse[];
  requirementSet: CatalogImportRequirementSet | null;
};