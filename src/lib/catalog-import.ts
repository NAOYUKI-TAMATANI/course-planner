import type { CatalogImportDocument } from "../types/catalog-import.js";
import { readImportCourse } from "./catalog-import-courses.ts";
import { readImportRequirementSet } from "./catalog-import-requirements.ts";
import { readArray, readInteger, readObject, readText } from "./catalog-import-values.ts";

// 科目キー・公式コードの重複と、前提科目・卒業要件の参照関係を検査する。
const validateReferences = (data: CatalogImportDocument): void => {
  const courseKeys = new Set<string>();
  const courseCodes = new Set<string>();

  for (const course of data.courses) {
    if (courseKeys.has(course.importKey)) {
      throw new Error(`科目キーが重複しています：${course.importKey}`);
    }
    courseKeys.add(course.importKey);

    if (course.courseCode !== null) {
      if (courseCodes.has(course.courseCode)) {
        throw new Error(`公式科目コードが重複しています：${course.courseCode}`);
      }
      courseCodes.add(course.courseCode);
    }
  }

  for (const course of data.courses) {
    for (const group of course.prerequisiteGroups) {
      for (const key of group) {
        if (!courseKeys.has(key)) {
          throw new Error(`${course.importKey}の前提科目がファイル内にありません：${key}`);
        }
      }
    }
  }

  const rules = data.requirementSet?.rules ?? [];
  const rulesByKey = new Map(rules.map((rule) => [rule.ruleKey, rule]));
  for (const rule of rules) {
    for (const key of rule.courseKeys) {
      if (!courseKeys.has(key)) {
        throw new Error(`${rule.ruleKey}の対象科目がファイル内にありません：${key}`);
      }
    }

    if (rule.kind !== "field") {
      if (rule.parentRuleKey !== null) {
        throw new Error(`${rule.ruleKey}：親ルールはfieldにだけ指定できます。`);
      }
      continue;
    }

    const parent = rule.parentRuleKey === null
      ? undefined
      : rulesByKey.get(rule.parentRuleKey);
    if (!parent || (parent.kind !== "category" && parent.kind !== "core")) {
      throw new Error(`${rule.ruleKey}：fieldの親にcategoryかcoreを指定してください。`);
    }
    const parentCourses = new Set(parent.courseKeys);
    if (rule.courseKeys.some((key) => !parentCourses.has(key))) {
      throw new Error(`${rule.ruleKey}に、親ルールの対象外の科目が含まれています。`);
    }
  }
};

// JSON文字列を取り込み用データへ変換し、全体の検査を実行する。
export const parseCatalogImport = (text: string): CatalogImportDocument => {
  if (typeof text !== "string" || text.length > 5_000_000) {
    throw new Error("取込JSONは500万文字以内の文字列で指定してください。");
  }

  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("JSONの形式が正しくありません。括弧やカンマを確認してください。");
  }

  const row = readObject(value, "取込データ", [
    "formatVersion", "sourceName", "admissionYear",
    "faculty", "courses", "requirementSet",
  ]);
  if (row.formatVersion !== 1) {
    throw new Error("対応する取込形式はformatVersion：1です。。");
  }

  const result: CatalogImportDocument = {
    formatVersion: 1,
    sourceName: readText(row.sourceName, "sourceName", false, 500),
    admissionYear: readInteger(row.admissionYear, "admissionYear", 1, 9999),
    faculty: readText(row.faculty, "faculty"),
    courses: readArray(row.courses, "courses", 5000).map(readImportCourse),
    requirementSet: readImportRequirementSet(row.requirementSet),
  };
  if (result.courses.length === 0 && result.requirementSet === null) {
    throw new Error("取り込む科目または卒業要件を指定してください。");
  }

  validateReferences(result);
  return result;
};