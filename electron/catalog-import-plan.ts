import { randomUUID } from "node:crypto";
import type { CatalogImportDocument } from "../src/types/catalog-import.js";
import type { CatalogExistingCourse, CatalogImportChoice, CatalogImportContext } from "../src/types/catalog-import-preview.js";
import { buildCatalogImportPreview } from "../src/lib/catalog-import-preview.js";
import { getCourseRestriction } from "../src/lib/course-eligibility.js";

// 取得済み科目を起点に、前提条件を順に満たせる科目を洗い出す。
const reachableCourses = (
  courses: readonly CatalogExistingCourse[],
  acquired: ReadonlySet<string>,
): Set<string> => {
  const reachable = new Set(acquired);
  let changed = true;

  while (changed) {
    changed = false;
    for (const course of courses) {
      if (!course.active || reachable.has(course.id)) continue;

      if (course.prerequisiteGroups.every(
        (group) => group.some((id) => reachable.has(id)),
      )) {
        reachable.add(course.id);
        changed = true;
      }
    }
  }
  return reachable;
};

// 取り込みキーを保存用の科目IDに対応付け、前提関係への影響を検査する。
export const prepareCatalogImportPlan = (
  data: CatalogImportDocument,
  context: CatalogImportContext,
  choices: readonly CatalogImportChoice[],
) => {
  const preview = buildCatalogImportPreview(data, context, choices);

  if (preview.errors.length > 0) {
    throw new Error(preview.errors.join("\n"));
  }
  if (preview.rows.some((row) => row.status === "pending")) {
    throw new Error("すべての取込科目の対応先を確認してください。");
  }
  if (preview.rows.every((row) => row.status === "skip") && !data.requirementSet) {
    throw new Error("反映する科目または卒業要件を選択してください。");
  }

  const courseIds = new Map<string, string>();

  for (const choice of choices) {
    if (choice.action === "skip") continue;

    const id = choice.action === "new"
      ? `course-${randomUUID()}` : choice.courseId!;
    courseIds.set(choice.importKey, id);
  }

  const idFor = (key: string): string => {
    const id = courseIds.get(key);
    if (!id) {
      throw new Error(`科目の対応先を確認できません：${key}`);
    }
    return id;
  };

  const existing = new Map(
    context.courses.map((course) => [course.id, course]),
  );
  const courses = data.courses
    .filter((course) => courseIds.has(course.importKey))
    .map((course): CatalogExistingCourse => {
      const { importKey, ...values } = course;
      const id = idFor(importKey);

      return {
        ...values,
        id,
        courseCode: course.courseCode ?? existing.get(id)?.courseCode ?? null,
        prerequisiteGroups: course.prerequisiteGroups.map(
          (group) => group.map(idFor),
        ),
      };
    });

  const effective = new Map(existing);
  for (const course of courses) {
    effective.set(course.id, course);
  }

  const allCourses = [...effective.values()];
  const acquired = new Set(
    context.snapshot.acquiredEnrollments.map((item) => item.courseId),
  );
  const beforeReachable = reachableCourses(context.courses, acquired);
  const afterReachable = reachableCourses(allCourses, acquired);
  const importedIds = new Set(courses.map((course) => course.id));

  const blocked = allCourses.filter((course) =>
    course.active && !afterReachable.has(course.id)
    && (importedIds.has(course.id) || beforeReachable.has(course.id)),
  );

  if (blocked.length > 0) {
    throw new Error(
      `前提科目を順に取得できない科目があります：${blocked.map((course) => course.name).join("、")}`,
    );
  }

  // 反映後の状態を仮に組み立て、履修中の科目が受講条件を満たすか確認する。
  const after = {
    ...context.snapshot,
    catalog: allCourses.filter((course) => course.active).map((course) => ({
      id: course.id,
      name: course.name,
      units: course.units,
      category: course.majorCategory,
      subCategory: course.subCategory,
      standardYear: course.minimumYear,
      method: course.method,
    })),
    courseOfferings: allCourses
      .filter((course) => course.active && course.offeringsConfirmed)
      .flatMap((course) => course.quarters.map((quarter) => ({
        courseId: course.id,
        quarter,
      }))),
    coursePrerequisites: allCourses.flatMap((course) =>
      course.prerequisiteGroups.flatMap((group, index) =>
        group.map((prerequisiteId) => ({
          courseId: course.id,
          prerequisiteId,
          groupNo: index + 1,
        })),
      ),
    ),
  };

  for (const enrollment of after.currentEnrollments) {
    const restriction = getCourseRestriction(enrollment.courseId, after);
    if (restriction !== null) {
      throw new Error(
        `履修中の「${enrollment.courseName}」に影響するため反映できません：${restriction}`,
      );
    }
  }
  return { courses, courseIds };
};