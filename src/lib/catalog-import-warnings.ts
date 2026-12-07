import type { CatalogImportDocument } from "../types/catalog-import.js";
import type {
  CatalogImportContext,
  CatalogImportPreviewRow,
} from "../types/catalog-import-preview.js";

// 科目の分類とは別に、卒業要件の区分への割り当てを確認する。
export const getCatalogRequirementWarnings = (
  data: CatalogImportDocument,
  context: CatalogImportContext,
  rows: readonly CatalogImportPreviewRow[],
): string[] => {
  const graduation = context.snapshot.graduationRequirements;
  const sectionIds = new Set(
    graduation.requirements
      .filter((rule) => rule.kind !== "total" && rule.kind !== "free")
      .map((rule) => rule.id),
  );
  const assignedExisting = new Set(
    graduation.requirementCourses
      .filter((item) => sectionIds.has(item.requirementId))
      .map((item) => item.courseId),
  );
  const assignedIncoming = new Set(
    (data.requirementSet?.rules ?? [])
      .filter((rule) => rule.kind !== "total" && rule.kind !== "free")
      .flatMap((rule) => rule.courseKeys),
  );
  const incomingByKey = new Map(
    data.courses.map((course) => [course.importKey, course]),
  );
  const existingById = new Map(
    context.courses.map((course) => [course.id, course]),
  );
  const unassignedNew: string[] = [];
  const unassignedExisting: string[] = [];
  const reclassified: string[] = [];

  for (const row of rows) {
    if (row.status === "pending" || row.status === "skip") continue;

    const incoming = incomingByKey.get(row.importKey);
    if (!incoming) continue;

    const current = existingById.get(row.targetCourseId ?? "");
    const assigned = data.requirementSet
      ? assignedIncoming.has(row.importKey)
      : assignedExisting.has(row.targetCourseId ?? "");

    if (!assigned) {
      (row.status === "new" ? unassignedNew : unassignedExisting)
        .push(incoming.name);
    }

    // 分類を変更しても、卒業要件を更新しなければ以前の割り当てが残る。
    if (!data.requirementSet && current && (
      incoming.faculty !== current.faculty
      || incoming.majorCategory !== current.majorCategory
      || incoming.subCategory !== current.subCategory
      || incoming.gradBucket !== current.gradBucket
    )) {
      reclassified.push(incoming.name);
    }
  }

  const warnings: string[] = [];
  for (const [label, names] of [
    ["新規", unassignedNew],
    ["既存", unassignedExisting],
  ] as const) {
    if (names.length > 0) {
      warnings.push(
        `${label}${names.length}科目は卒業要件の区分別内訳に未割り当てです：${names.join("、")}。`
        + "取得後は総取得単位に反映されますが、区分別の進捗には集計されません。",
      );
    }
  }

  if (reclassified.length > 0) {
    warnings.push(
      `分類を変更する${reclassified.length}科目は、卒業要件の現在の割り当てを維持します：${reclassified.join("、")}。`,
    );
  }

  return warnings;
};