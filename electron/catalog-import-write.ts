import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type { CatalogImportDocument } from "../src/types/catalog-import.js";
import type { CatalogImportChoice } from "../src/types/catalog-import-preview.js";
import { readCatalogImportContext } from "./catalog-import-context.js";
import { prepareCatalogImportPlan } from "./catalog-import-plan.js";
import { cleanRestoredBasket, readPlannerSnapshot } from "./planner-repository.js";

// 確認時点のデータと照合し、取り込み全体を1つのトランザクションで反映する。
export const commitCatalogImport = (
  connection: Database.Database,
  data: CatalogImportDocument,
  choices: readonly CatalogImportChoice[],
  expectedRevision: string,
  sourceHash: string,
) => {
  const apply = connection.transaction(() => {
    const context = readCatalogImportContext(connection);

    if (context.revision !== expectedRevision) {
      throw new Error("確認後にデータが変更されました。ファイルを選び直してください。");
    }
    if (!/^[0-9a-f]{64}$/.test(sourceHash)) {
      throw new Error("取込ファイルのハッシュが正しくありません。");
    }

    const plan = prepareCatalogImportPlan(data, context, choices);
    const batchId = `catalog-${randomUUID()}`;

    connection.prepare(`
      INSERT INTO import_batches (
        id, source_name, source_hash, imported_at, imported_count, excluded_count
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      batchId,
      data.sourceName,
      sourceHash,
      new Date().toISOString(),
      plan.courses.length,
      data.courses.length - plan.courses.length,
    );

    // 科目の基本情報・開講Q・前提科目を、新規登録または更新する。
    const saveCourse = connection.prepare(`
      INSERT INTO courses (
        id, course_code, name, faculty, category, major_category, subcategory,
        units, minimum_year, method, grad_bucket, active,
        offerings_confirmed, import_batch_id
      ) VALUES (
        @id, @courseCode, @name, @faculty, @category, @majorCategory, @subCategory,
        @units, @minimumYear, @method, @gradBucket, @active,
        @offeringsConfirmed, @batchId
      )
      ON CONFLICT(id) DO UPDATE SET
        course_code = excluded.course_code, name = excluded.name,
        faculty = excluded.faculty, category = excluded.category,
        major_category = excluded.major_category, subcategory = excluded.subcategory,
        units = excluded.units, minimum_year = excluded.minimum_year,
        method = excluded.method, grad_bucket = excluded.grad_bucket,
        active = excluded.active, offerings_confirmed = excluded.offerings_confirmed,
        import_batch_id = excluded.import_batch_id
    `);

    for (const course of plan.courses) {
      saveCourse.run({
        id: course.id,
        courseCode: course.courseCode,
        name: course.name,
        faculty: course.faculty,
        category: `${course.majorCategory} / ${course.subCategory}`,
        majorCategory: course.majorCategory,
        subCategory: course.subCategory,
        units: course.units,
        minimumYear: course.minimumYear,
        method: course.method,
        gradBucket: course.gradBucket,
        active: Number(course.active),
        offeringsConfirmed: Number(course.offeringsConfirmed),
        batchId,
      });
    }

    const clearOfferings = connection.prepare(
      "DELETE FROM course_offerings WHERE course_id = ?",
    );
    const clearPrerequisites = connection.prepare(
      "DELETE FROM course_prerequisites WHERE course_id = ?",
    );
    const addOffering = connection.prepare(
      "INSERT INTO course_offerings (course_id, quarter) VALUES (?, ?)",
    );
    const addPrerequisite = connection.prepare(`
      INSERT INTO course_prerequisites (course_id, prerequisite_id, group_no)
       VALUES (?, ?, ?)
    `);

    for (const course of plan.courses) {
      clearOfferings.run(course.id);
      clearPrerequisites.run(course.id);

      for (const quarter of course.quarters) {
        addOffering.run(course.id, quarter);
      }

      course.prerequisiteGroups.forEach((group, index) => {
        for (const prerequisiteId of group) {
          addPrerequisite.run(course.id, prerequisiteId, index + 1);
        }
      });
    }

    let requirementSetId =
      context.snapshot.graduationRequirements.requirementSet.id;

    // 卒業要件は新しいセットとして保存し、使用する要件を切り替える。
    if (data.requirementSet) {
      const set = data.requirementSet;
      requirementSetId = `requirements-${randomUUID()}`;

      connection.prepare(`
        INSERT INTO requirement_sets (
          id, name, admission_year, faculty, total_units, source_title, provisional
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        requirementSetId,
        set.name,
        data.admissionYear,
        data.faculty,
        set.totalUnits,
        set.sourceTitle,
        Number(set.provisional),
      );

      const ruleIds = new Map(set.rules.map(
        (rule) => [rule.ruleKey, `requirement-${randomUUID()}`],
      ));
      const addRule = connection.prepare(`
        INSERT INTO graduation_requirements (
          id, set_id, rule_key, major_label, category_label, required_units,
          note, badge, kind, sort_order, parent_id, display_row
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
      `);
      const addTarget = connection.prepare(`
        INSERT INTO requirement_courses (requirement_id, course_id)
        VALUES (?, ?)
      `);

      for (const [index, rule] of set.rules.entries()) {
        const ruleId = ruleIds.get(rule.ruleKey)!;

        addRule.run(
          ruleId,
          requirementSetId,
          rule.ruleKey,
          rule.majorLabel,
          rule.categoryLabel,
          rule.requiredUnits,
          rule.note,
          rule.badge,
          rule.kind,
          index,
          Number(rule.displayRow),
        );

        for (const key of rule.courseKeys) {
          addTarget.run(ruleId, plan.courseIds.get(key)!);
        }
      }

      const setParent = connection.prepare(
        "UPDATE graduation_requirements SET parent_id = ? WHERE id = ?",
      );

      for (const rule of set.rules) {
        if (rule.parentRuleKey !== null) {
          setParent.run(
            ruleIds.get(rule.parentRuleKey)!,
            ruleIds.get(rule.ruleKey)!,
          );
        }
      }

      connection.prepare(
        "UPDATE student_settings SET requirement_set_id = ? WHERE id = 1",
      ).run(requirementSetId);
    }

    // 更新後に受講できない科目をカゴから外し、DBの参照関係を最終確認する。
    const removedBasketCourseNames = cleanRestoredBasket(connection);

    if (connection.prepare("PRAGMA foreign_key_check").all().length > 0) {
      throw new Error("更新後のDBの参照関係を確認できませんでした。");
    }

    return {
      batchId,
      importedCount: plan.courses.length,
      excludedCount: data.courses.length - plan.courses.length,
      requirementSetId,
      removedBasketCourseNames,
      snapshot: readPlannerSnapshot(connection),
    };
  });

  return apply.immediate();
};