import type { GraduationRequirement } from "./planners.js";

// 取り込む1科目の情報。開講Qや前提科目も含む。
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

// 卒業要件の各ルールと、それらをまとめた要件セットの形式。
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

// JSONファイル全体の形式。卒業要件を更新しない場合はrequirementSetをnullにする。
export type CatalogImportDocument = {
  formatVersion: 1;
  sourceName: string;
  admissionYear: number;
  faculty: string;
  courses: CatalogImportCourse[];
  requirementSet: CatalogImportRequirementSet | null;
};