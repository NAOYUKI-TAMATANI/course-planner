import type { PlannerSnapshot } from "../types/planners.js";
import type { CoursePrerequisite } from "../types/course.js";

export const meetsCoursePrerequisites = (
  courseId: string,
  coursePrerequisites: readonly CoursePrerequisite[],
  acquiredCourseIds: ReadonlySet<string>,
): boolean => {
  const prerequisites = coursePrerequisites.filter(
    (prerequisite) => prerequisite.courseId === courseId,
  );
  const groupNumbers = new Set(
    prerequisites.map((prerequisite) => prerequisite.groupNo),
  );

  return [...groupNumbers].every((groupNo) =>
    prerequisites.some(
      (prerequisite) =>
        prerequisite.groupNo === groupNo &&
        acquiredCourseIds.has(prerequisite.prerequisiteId),
    ),
  );
};

export const getCourseRestriction = (
  courseId: string,
  snapshot: PlannerSnapshot,
): string | null => {
  if (snapshot.currentTerm.closedAt !== null) {
    return "在籍期間の学期がすべて終了しています。"
  }

  const course = snapshot.catalog.find(
    (course) => course.id === courseId,
  );

  if (course === undefined) {
    return "この科目は現在のカタログにありません。";
  }

  const acquiredCourseIds = new Set(
    snapshot.acquiredEnrollments.map(
      (enrollment) => enrollment.courseId,
    ),
  );

  if (acquiredCourseIds.has(courseId)) {
    return "すでに習得済みの科目です。";
  }

  if (snapshot.currentTerm.yearLevel < course.standardYear) {
    return `${course.standardYear}年次以降に履修できる科目です。`;
  }

  const isOffered = snapshot.courseOfferings.some(
    (offering) =>
      offering.courseId === courseId &&
      offering.quarter === snapshot.currentTerm.quarter,
  );

  if (!isOffered) {
    return "現在のQで確認済みの開講情報はありません。";
  }

  if (!meetsCoursePrerequisites(
    courseId,
    snapshot.coursePrerequisites,
    acquiredCourseIds,
  )) {
    return "前提科目を取得していません。";
  }

  return null;
};