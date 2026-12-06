import type Database from "better-sqlite3";
import catalogRows from "./data/catalog.json";
import { initialRequirements } from "./initial-requirement";

// 専門基礎の必修30科目として扱う、科目IDの一覧。
const coreCourseIds = [
  "c097", "c098", "c099", "c100", "c101",
  "c102", "c103", "c104", "c105", "c106",
  "c107", "c108", "c109", "c110", "c111",
  "c112", "c113", "c114", "c115", "c116",
  "c117", "c118", "c119", "c120", "c121",
  "c122", "c123", "c124", "c125", "c126",
];

// 必修30科目を、指定された卒業要件版に対応付けて登録する。
export const seedCoreRequirementCourses = (
  connection: Database.Database,
  requirementSetId: string
): void => {
  const requirementId = `${requirementSetId}:major-base`;

  const insertRequirementCourse = connection.prepare(`
    INSERT INTO requirement_courses (
      requirement_id, course_id
    )
    VALUES (
      @requirementId, @courseId
    )
    ON CONFLICT(requirement_id, course_id) DO NOTHING
  `);

  for (const courseId of coreCourseIds) {
    insertRequirementCourse.run({
      requirementId,
      courseId,
    });
  }
}

// 必修30科目の区分以外は、分類や科目IDの条件から対象科目を選んで登録する。
export const seedOtherRequirementCourses = (
  connection: Database.Database,
  requirementSetId: string
): void => {
  const majorCategories = [
    "情報システム",
    "マネジメント",
    "情報社会とデータサイエンス",
    "TOUゼミ",
    "指定演習",
  ];

  const courses = catalogRows.filter(
    (row) => row.faculty !== "人間福祉学部"
  );

  const requirements = initialRequirements.filter(
    (requirement) => requirement.kind !== "core"
  );

  const insertRequirementCourse = connection.prepare(`
    INSERT INTO requirement_courses (
      requirement_id, course_id
    )
    VALUES (
      @requirementId, @courseId
    )
    ON CONFLICT(requirement_id, course_id) DO NOTHING
  `);

  for (const requirement of requirements) {
    const requirementId = `${requirementSetId}:${requirement.ruleKey}`;

    for (const course of courses) {
      const isCore = coreCourseIds.includes(course.id);
      let eligible = false;

      switch (requirement.ruleKey) {
        case "basic":
          eligible = course.id === "c001";
          break;

        case "language":
          eligible = course.shokubun === "外国語科目";
          break;

        case "liberal":
          eligible =
            course.grad_bucket === "教養科目（人文・社会・自然・健康）";
          break;

        case "major":
          eligible =
            majorCategories.includes(course.chukubun) && !isCore;
          break;

        case "free":
        case "total":
          eligible = true;
          break;

        default:
          if (requirement.kind !== "field") {
            throw new Error(
              `対象科目の判定が未定義です： ${requirement.ruleKey}`
            );
          }
          eligible =
            course.chukubun === requirement.categoryLabel && !isCore;
          break;
      }

      if (eligible) {
        insertRequirementCourse.run({
          requirementId,
          courseId: course.id,
        });
      }
    }
  }
};