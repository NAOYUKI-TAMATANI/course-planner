import type { CatalogImportCourse } from "../types/catalog-import.js";
import { readArray, readBoolean, readInteger, readObject, readText } from "./catalog-import-values.ts";

// 科目の各項目と開講Qの整合性を検査し、取り込み用データに整える。
export const readImportCourse = (
  value: unknown,
  index: number,
): CatalogImportCourse => {
  const label = `courses[${index}]`;
  const row = readObject(value, label, [
    "importKey", "courseCode", "name", "faculty",
    "majorCategory", "subCategory", "units", "minimumYear",
    "method", "gradBucket", "active", "offeringsConfirmed",
    "quarters", "prerequisiteGroups",
  ]);

  const importKey = readText(row.importKey, `${label}.importKey`);
  const offeringsConfirmed = readBoolean(
    row.offeringsConfirmed, `${label}.offeringsConfirmed`,
  );
  const quarters = readArray(row.quarters, `${label}.quarters`, 4)
    .map((quarter, quarterIndex) =>
      readInteger(quarter, `${label}.quarters[${quarterIndex}]`, 1, 4),
    );

  if (new Set(quarters).size !== quarters.length) {
    throw new Error(`${label}の開講Qが重複しています。`);
  }
  if (offeringsConfirmed && quarters.length === 0) {
    throw new Error(`${label}に確認済みの開講Qを指定してください。`);
  }
  if (!offeringsConfirmed && quarters.length > 0) {
    throw new Error(`${label}の開講が未確認の場合、quartersは空にしてください。`);
  }

  // 前提科目の空グループ・グループ内の重複・自分自身への参照を拒否する。
  const prerequisiteGroups = readArray(
    row.prerequisiteGroups, `${label}.prerequisiteGroups`,
  ).map((group, groupIndex) => {
    const groupLabel = `${label}.prerequisiteGroups[${groupIndex}]`;
    const members = readArray(group, groupLabel).map((member, memberIndex) =>
      readText(member, `${groupLabel}[${memberIndex}]`),
    );

    if (members.length === 0) {
      throw new Error(`${groupLabel}に1件以上の科目キーを指定してください。`);
    }
    if (new Set(members).size !== members.length) {
      throw new Error(`${groupLabel}内で科目キーが重複しています。`);
    }
    if (members.includes(importKey)) {
      throw new Error(`${groupLabel}に自分自身を指定できません。`);
    }

    return members;
  });

  return {
    importKey,
    courseCode: row.courseCode === null
      ? null
      : readText(row.courseCode, `${label}.courseCode`),
    name: readText(row.name, `${label}.name`),
    faculty: readText(row.faculty, `${label}.faculty`),
    majorCategory: readText(row.majorCategory, `${label}.majorCategory`),
    subCategory: readText(row.subCategory, `${label}.subCategory`, true),
    units: readInteger(row.units, `${label}.units`),
    minimumYear: readInteger(row.minimumYear, `${label}.minimumYear`, 1, 8),
    method: readText(row.method, `${label}.method`),
    gradBucket: readText(row.gradBucket, `${label}.gradBucket`, true),
    active: readBoolean(row.active, `${label}.active`),
    offeringsConfirmed,
    quarters: quarters.sort((left, right) => left - right),
    prerequisiteGroups,
  };
};