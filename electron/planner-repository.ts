import type { Course, CourseOffering, CoursePrerequisite } from "../src/types/course.js";
import type {
  CurrentEnrollment, PlannerSnapshot, Term, Grade, AcquiredEnrollment, GpaEntry, FailedEnrollment, CorrectionGrade, GradeCorrection, GraduationRequirement, GraduationRequirementCourse, GraduationRequirements, GraduationRequirementSet, QualificationCourse, QualificationSetting, QualificationDisableResult, AdvanceTermResult, QualificationRevocation
} from "../src/types/planners.js";
import { getDatabase } from "./database.js";
import { getCourseRestriction, meetsCoursePrerequisites } from "../src/lib/course-eligibility.js";
import { calculateGraduationProgress } from "../src/lib/graduation-progress.js";
import type Database from "better-sqlite3";

// 適用中の卒業要件と、各区分・対象科目をDBから読み出す。
const readGraduationRequirements = (
  connection: Database.Database = getDatabase(),
): GraduationRequirements => {

  const requirementSet = connection
    .prepare<[], GraduationRequirementSet>(`
        SELECT 
          rs.id,
          rs.name,
          rs.total_units AS totalUnits,
          rs.provisional
        FROM student_settings AS s
        JOIN requirement_sets AS rs ON rs.id = s.requirement_set_id
        WHERE s.id = 1
      `)
    .get();

  if (requirementSet === undefined) {
    throw new Error("卒業要件版が設定されていません。");
  }

  const requirements = connection
    .prepare<[string], GraduationRequirement>(`
        SELECT 
          id,
          rule_key AS ruleKey,
          major_label AS majorLabel,
          category_label AS categoryLabel,
          required_units AS requiredUnits,
          note,
          badge,
          kind,
          parent_id AS parentId,
          display_row AS displayRow
        FROM graduation_requirements
        WHERE set_id = ?
        ORDER BY sort_order, id
      `)
    .all(requirementSet.id);

  const requirementCourses = connection
    .prepare<[string], GraduationRequirementCourse>(`
        SELECT 
          rc.requirement_id AS requirementId,
          rc.course_id AS courseId,
          c.name AS courseName
        FROM requirement_courses AS rc
        JOIN graduation_requirements AS r ON r.id = rc.requirement_id
        JOIN courses AS c ON c.id = rc.course_id
        WHERE r.set_id = ?
        ORDER BY r.sort_order, r.id, rc.course_id
      `)
    .all(requirementSet.id);

  return { requirementSet, requirements, requirementCourses };
};

// 資格の有効状態と、認定対象になる科目をDBから読み出す。
const readQualificationSettings = (
  connection: Database.Database = getDatabase(),
): QualificationSetting[] => {

  const sources = connection
    .prepare<[], { id: string; name: string; enabled: 0 | 1 }>(`
          SELECT id, name, enabled
          FROM credit_sources
          WHERE kind = 'qualification'
          ORDER BY id
      `)
    .all();

  const readCourses = connection.prepare<[string], QualificationCourse>(`
      SELECT 
        c.id AS courseId, 
        c.name AS courseName, 
        c.units
      FROM credit_source_courses AS sc
      JOIN courses AS c ON c.id = sc.course_id
      WHERE sc.source_id = ?
      ORDER BY c.id
    `);

  return sources.map((source) => ({
    id: source.id,
    name: source.name,
    enabled: source.enabled === 1,
    courses: readCourses.all(source.id),
  }));
};

// 科目・履修・成績・履歴を読み取り、卒業進捗を含めた画面用データにまとめる。
export const readPlannerSnapshot = (
  connection: Database.Database = getDatabase(),
): PlannerSnapshot => {

  const currentTerm = connection
    .prepare<[], Term>(`
        SELECT 
          t.id,
          t.term_no AS termNo,
          t.academic_year AS academicYear,
          t.quarter,
          t.year_level AS yearLevel,
          t.closed_at AS closedAt
        FROM student_settings AS s
        JOIN terms AS t
          ON t.id = s.current_term_id
        WHERE s.id = 1
      `)
    .get();

  if (currentTerm === undefined) {
    throw new Error("現在の学期が設定されていません。");
  }

  const catalog = connection
    .prepare<[], Course>(`
        SELECT 
          id,
          name,
          units,
          major_category AS category,
          subCategory AS subCategory,
          minimum_year AS standardYear,
          method
        FROM courses
        WHERE active = 1
        ORDER BY id
      `)
    .all();

  const courseOfferings = connection
    .prepare<[], CourseOffering>(`
        SELECT o.course_id AS courseId, o.quarter
        FROM course_offerings AS o
        JOIN courses AS c ON c.id = o.course_id
        WHERE c.active = 1 AND c.offerings_confirmed = 1
        ORDER BY o.course_id, o.quarter
      `)
    .all();

  const coursePrerequisites = connection
    .prepare<[], CoursePrerequisite>(`
        SELECT 
          course_id AS courseId,
          prerequisite_id AS prerequisiteId,
          group_no AS groupNo
        FROM course_prerequisites
        ORDER BY course_id, group_no, prerequisite_id
      `)
    .all();

  const basketRows = connection
    .prepare<[], { courseId: string }>(`
        SELECT course_id AS courseId
        FROM course_basket
        ORDER BY added_at, course_id
      `)
    .all();

  const basketCourseIds = basketRows.map((row) => row.courseId);

  const currentEnrollments = connection
    .prepare<[number], CurrentEnrollment>(`
        SELECT 
          id,
          course_id AS courseId,
          course_name_snapshot AS courseName,
          units_snapshot AS units,
          draft_grade AS draftGrade
        FROM enrollments
        WHERE term_id = ? AND status = 'enrolled'
        ORDER BY id
      `)
    .all(currentTerm.id);

  const acquiredEnrollments = connection
    .prepare<[], AcquiredEnrollment>(`
        SELECT 
          e.id,
          e.course_id AS courseId,
          e.course_name_snapshot AS courseName,
          e.units_snapshot AS units,
          e.grade,
          e.source_type AS sourceType,
          t.year_level AS yearLevel,
          t.quarter
        FROM enrollments AS e
        LEFT JOIN terms AS t ON t.id = e.term_id
        WHERE e.status = 'acquired'
        ORDER BY
          t.term_no DESC NULLS LAST,
          CASE WHEN t.id IS NULL THEN e.id END ASC,
          e.confirmed_at DESC,
          e.id DESC
      `)
    .all();

  if (currentTerm === undefined) {
    throw new Error("現在の学期が設定されていません。");
  }

  const gpaEntries = connection
    .prepare<[], GpaEntry>(`
        SELECT grade, units_snapshot AS units
        FROM enrollments
        WHERE status IN ('acquired', 'failed')
      `)
    .all();

  const failedEnrollments = connection
    .prepare<[], FailedEnrollment>(`
        SELECT 
          e.id,
          e.course_id AS courseId,
          e.course_name_snapshot AS courseName,
          e.units_snapshot AS units,
          e.grade,
          e.attempt_number AS attemptNumber,
          t.year_level AS yearLevel,
          t.quarter
        FROM enrollments AS e
        LEFT JOIN terms AS t ON t.id = e.term_id
        WHERE e.status = 'failed'
        ORDER BY t.term_no DESC NULLS LAST, e.confirmed_at DESC, e.id DESC
      `)
    .all();

  const gradeCorrections = connection
    .prepare<[], GradeCorrection>(`
        SELECT 
          c.id,
          c.enrollment_id AS enrollmentId,
          e.course_name_snapshot AS courseName,
          c.previous_grade AS previousGrade,
          c.corrected_grade AS correctedGrade,
          c.reason,
          c.corrected_at AS correctedAt,
          t.year_level AS yearLevel,
          t.quarter
        FROM grade_corrections AS c
        JOIN enrollments AS e ON e.id = c.enrollment_id
        LEFT JOIN terms AS t ON t.id = e.term_id
        ORDER BY c.corrected_at DESC, c.id DESC
      `)
    .all();

  const qualificationRevocations = connection
    .prepare<[], QualificationRevocation>(`
        SELECT 
          e.id,
          e.course_name_snapshot AS courseName,
          s.name AS qualificationName,
          e.confirmed_at AS confirmedAt,
          e.revoked_at AS revokedAt
        FROM enrollments AS e
        JOIN credit_sources AS s ON s.id = e.source_id
        WHERE e.source_type = 'qualification'
          AND e.status = 'recognition_revoked'
        ORDER BY e.revoked_at DESC, e.id DESC
      `)
    .all();

  const graduationRequirements = readGraduationRequirements(connection);

  return {
    catalog,
    currentTerm,
    basketCourseIds,
    currentEnrollments,
    acquiredEnrollments,
    gpaEntries,
    failedEnrollments,
    gradeCorrections,
    courseOfferings,
    coursePrerequisites,
    qualificationSettings: readQualificationSettings(connection),
    qualificationRevocations,
    graduationRequirements,
    graduationProgress: calculateGraduationProgress(
      graduationRequirements,
      acquiredEnrollments,
    ),
  };
};

// カゴ操作：受講条件・重複の確認と、科目の追加・個別削除。
const assertCourseCanBeRegistered = (
  courseId: string,
  snapshot: PlannerSnapshot,
): void => {
  const restriction = getCourseRestriction(courseId, snapshot);

  if (restriction !== null) {
    const courseName =
      snapshot.catalog.find((course) => course.id === courseId)?.name ??
      courseId;

    throw new Error(`${courseName}:${restriction}`);
  }

  const isRegistered = snapshot.currentEnrollments.some(
    (enrollment) => enrollment.courseId === courseId,
  );

  if (isRegistered) {
    throw new Error("すでに履修登録済みの科目です。");
  }
};

export const addCourseToBasket = (courseId: string): void => {
  const connection = getDatabase();

  const add = connection.transaction(() => {
    const snapshot = readPlannerSnapshot();
    assertCourseCanBeRegistered(courseId, snapshot);

    connection
      .prepare<[string, string]>(`
          INSERT INTO course_basket (course_id, added_at)
          VALUES (?, ?)
          ON CONFLICT(course_id) DO NOTHING
      `)
      .run(courseId, new Date().toISOString());
  });
  add.immediate();
};

export const removeCourseFromBasket = (
  courseId: string,
  connection: Database.Database = getDatabase(),
): void => {

  connection
    .prepare<[string]>(`
        DELETE FROM course_basket
        WHERE course_id= ?
    `)
    .run(courseId);
};

// 資格認定：ON/OFFの切替、N評価の付与・取消と、前提科目への影響確認。
export const grantEnabledQualificationCredits = (
  connection: Database.Database = getDatabase(),
): string[] => {

  const grant = connection.prepare<{
    sourceId: string;
    courseId: string;
    courseName: string;
    units: number;
    now: string;
  }>(`
    INSERT INTO enrollments(
      course_id, source_type, source_id, status, grade,
      course_name_snapshot, units_snapshot, registered_at, confirmed_at, legacy_record
    )
    SELECT 
      @courseId, 'qualification', @sourceId, 'acquired', 'N',
      @courseName, @units, @now, @now, 0
    WHERE NOT EXISTS (
      SELECT 1
      FROM enrollments
      WHERE course_id = @courseId
        AND status IN ('enrolled', 'acquired')
    )
  `);

  const now = new Date().toISOString();
  const grantedCourseNames: string[] = [];

  for (const source of readQualificationSettings(connection)) {
    if (!source.enabled) {
      continue;
    }

    for (const course of source.courses) {
      const result = grant.run({ sourceId: source.id, ...course, now });

      if (result.changes === 1) {
        removeCourseFromBasket(course.courseId, connection);
        grantedCourseNames.push(course.courseName);
      }
    }
  }

  return grantedCourseNames;
};

export const enableQualification = (sourceId: string): string[] => {
  const connection = getDatabase();

  const enable = connection.transaction(() => {
    const result = connection
      .prepare<[string]>(`
          UPDATE credit_sources
          SET enabled = 1
          WHERE id = ? AND kind = 'qualification'
        `)
      .run(sourceId);

    if (result.changes !== 1) {
      throw new Error("指定された資格が見つかりません");
    }

    return grantEnabledQualificationCredits();
  });

  return enable.immediate();
};


export const disableQualification = (
  sourceId: string,
): QualificationDisableResult => {
  const connection = getDatabase();

  const disable = connection.transaction(() => {
    const result = connection
      .prepare<[string]>(`
          UPDATE credit_sources
          SET enabled = 0
          WHERE id = ? AND kind = 'qualification'
        `)
      .run(sourceId);

    if (result.changes !== 1) {
      throw new Error("指定された資格が見つかりません");
    }

    const before = readPlannerSnapshot();
    const revokedCourses = connection
      .prepare<[string, string], { courseId: string; courseName: string }>(`
        UPDATE enrollments
        SET status = 'recognition_revoked', revoked_at = ?
        WHERE source_type = 'qualification'
          AND source_id = ?
          AND status = 'acquired'
        RETURNING
          course_id AS courseId,
          course_name_snapshot AS courseName
      `)
      .all(new Date().toISOString(), sourceId);

    const acquiredBefore = new Set(
      before.acquiredEnrollments.map((enrollment) => enrollment.courseId),
    );
    const acquiredAfter = new Set(acquiredBefore);

    for (const course of revokedCourses) {
      acquiredAfter.delete(course.courseId);
    }

    const losesPrerequisites = (courseId: string): boolean =>
      meetsCoursePrerequisites(courseId, before.coursePrerequisites, acquiredBefore) &&
      !meetsCoursePrerequisites(courseId, before.coursePrerequisites, acquiredAfter);

    const protectedEnrollments = [
      ...before.currentEnrollments,
      ...before.acquiredEnrollments.filter(
        (enrollment) => acquiredAfter.has(enrollment.courseId),
      ),
    ];
    const blockedEnrollment = protectedEnrollments.find(
      (enrollment) => losesPrerequisites(enrollment.courseId),
    );

    if (blockedEnrollment) {
      throw new Error(
        `「${blockedEnrollment.courseName}」の前提科目が不足するため、認定を取り消せません。`,
      );
    }

    const removedBasketCourseNames: string[] = [];

    for (const courseId of before.basketCourseIds) {
      if (losesPrerequisites(courseId)) {
        const course = before.catalog.find((entry) => entry.id === courseId);
        removeCourseFromBasket(courseId);
        removedBasketCourseNames.push(course?.name ?? courseId);
      }
    }

    return {
      revokedCourseNames: revokedCourses.map((course) => course.courseName),
      removedBasketCourseNames,
    }
  });

  return disable.immediate();
};

// カゴの全消去と一括履修登録。登録できない科目があれば、登録全体を取り消す。
export const clearCourseBasket = (): void => {
  const connection = getDatabase();
  connection.prepare("DELETE FROM course_basket").run();
};

export const registerBasketCourses = (): number => {
  const connection = getDatabase();

  const register = connection.transaction(() => {
    const snapshot = readPlannerSnapshot();
    const { currentTerm, basketCourseIds } = snapshot;

    if (currentTerm.closedAt !== null) {
      throw new Error("現在の学期は締め切られています。");
    }

    if (basketCourseIds.length === 0) {
      throw new Error("履修カゴに科目を追加してください。");
    }

    for (const courseId of basketCourseIds) {
      assertCourseCanBeRegistered(courseId, snapshot);
    }

    const result = connection
      .prepare<{ termId: number; registeredAt: string }>(`
        INSERT INTO enrollments (
          course_id, attempt_number, term_id, source_type, status,
          course_name_snapshot, units_snapshot, registered_at, legacy_record
        )
        SELECT 
        c.id,
        COALESCE((
          SELECT MAX(e.attempt_number)
          FROM enrollments AS e
          WHERE e.course_id = c.id AND e.source_type = 'course'
        ), 0) + 1,
        @termId, 'course', 'enrolled', c.name, c.units, @registeredAt, 0
      FROM course_basket AS b
      JOIN courses AS c ON c.id = b.course_id
      WHERE c.active = 1
        AND NOT EXISTS (
          SELECT 1
          FROM enrollments AS e
          WHERE e.course_id = c.id
            AND e.status IN ('enrolled', 'acquired')
        )
      ORDER BY b.added_at, b.course_id
    `)
      .run({
        termId: currentTerm.id,
        registeredAt: new Date().toISOString(),
      });

    if (result.changes !== basketCourseIds.length) {
      throw new Error("履修登録できない科目がカゴに含まれています。");
    }

    clearCourseBasket();

    return result.changes;
  });

  return register.immediate();
};

// 未確定の履修操作：現在の学期の登録解除と、仮成績の保存。
export const cancelEnrollment = (enrollmentId: number): string[] => {
  const connection = getDatabase();

  const cancel = connection.transaction(() => {
    const result = connection
      .prepare<[number]>(`
          DELETE FROM enrollments
          WHERE id = ?
            AND status = 'enrolled'
            AND term_id = (
              SELECT t.id
              FROM student_settings AS s
              JOIN terms AS t ON t.id = s.current_term_id
              WHERE s.id = 1 AND t.closed_at IS NULL
            )
        `)
      .run(enrollmentId);

    if (result.changes !== 1) {
      throw new Error("取り消せる履修記録が見つかりません");
    }

    return grantEnabledQualificationCredits();
  });

  return cancel.immediate();
};

export const saveDraftGrade = (enrollmentId: number, grade: Grade): void => {
  const connection = getDatabase();

  const result = connection
    .prepare<[Grade, number]>(`
        UPDATE enrollments
        SET draft_grade = ?
        WHERE id = ?
          AND status = 'enrolled'
          AND term_id = (
            SELECT t.id
            FROM student_settings AS s
            JOIN terms AS t ON t.id = s.current_term_id
            WHERE s.id = 1 AND t.closed_at IS NULL
          )
      `)
    .run(grade, enrollmentId);

  if (result.changes !== 1) {
    throw new Error("仮成績を保存できる履修記録が見つかりません。");
  }
};

// 仮成績の確定・学期更新・N認定・カゴ整理を、一括で行う。
export const advanceTerm = (): AdvanceTermResult => {
  const connection = getDatabase();

  const advance = connection.transaction(() => {
    const { currentTerm, currentEnrollments } = readPlannerSnapshot();

    if (currentTerm.closedAt !== null) {
      throw new Error("現在の学期はすでに終了しています。");
    }

    if (currentEnrollments.length === 0) {
      throw new Error("履修中の科目がないため、学期を更新できません。");
    }

    if (currentEnrollments.some((enrollment) => enrollment.draftGrade === null)) {
      throw new Error("すべての履修中の科目の成績を入力してください。");
    }

    const schedule = connection
      .prepare<[number], { maxTerms: number; nextTermId: number | null }>(`
        SELECT s.max_terms AS maxTerms, t.id AS nextTermId
        FROM student_settings AS s
        LEFT JOIN terms AS t
          ON t.term_no = ?
          AND t.term_no <= s.max_terms
          AND t.closed_at IS NULL
        WHERE s.id = 1
     `)
      .get(currentTerm.termNo + 1);

    if (
      !schedule ||
      (currentTerm.termNo < schedule.maxTerms && schedule.nextTermId === null)
    ) {
      throw new Error("次の学期の設定を確認してください。");
    }

    const now = new Date().toISOString();

    connection
      .prepare<[string, number]>(`
        UPDATE enrollments
        SET grade = draft_grade,
            status = CASE WHEN draft_grade = 'F' THEN 'failed' ELSE 'acquired' END,
            draft_grade = NULL,
            confirmed_at = ?
        WHERE term_id= ? AND status = 'enrolled'
    `)
      .run(now, currentTerm.id);

    connection
      .prepare<[string, number]>("UPDATE terms SET closed_at = ? WHERE id = ?")
      .run(now, currentTerm.id);

    if (schedule.nextTermId !== null) {
      connection
        .prepare<[number]>("UPDATE student_settings SET current_term_id = ? WHERE id = 1")
        .run(schedule.nextTermId);
    }

    const grantedCourseNames = grantEnabledQualificationCredits();
    const updatedSnapshot = readPlannerSnapshot();
    const removedCourseNames: string[] = [];
    const readCourseName = connection.prepare<[string], { name: string }>(
      "SELECT name FROM courses WHERE id = ?",
    );

    for (const courseId of updatedSnapshot.basketCourseIds) {
      const restriction = getCourseRestriction(courseId, updatedSnapshot);

      if (restriction === null) {
        continue;
      }

      const courseName = readCourseName.get(courseId)?.name ?? courseId;
      removeCourseFromBasket(courseId);
      removedCourseNames.push(courseName);
    }

    return { removedCourseNames, grantedCourseNames };
  });

  return advance.immediate();
};

// 訂正履歴を追加し、DBの連動処理（トリガー）で成績へ反映する。
export const correctGrade = (
  enrollmentId: number,
  previousGrade: CorrectionGrade,
  correctedGrade: CorrectionGrade,
  reason: string,
): void => {
  const trimmedReason = reason.trim();

  if (previousGrade === correctedGrade) {
    throw new Error("現在と異なる評価を選んでください。");
  }

  if (trimmedReason.length === 0 || trimmedReason.length > 500) {
    throw new Error("訂正理由を1～500文字で入力してください。");
  }

  const connection = getDatabase();

  connection
    .prepare<[number, CorrectionGrade, CorrectionGrade, string, string]>(`
        INSERT INTO grade_corrections (
          enrollment_id, previous_grade, corrected_grade, reason, corrected_at
        )
        VALUES (?, ?, ?, ?, ?)
    `)
    .run(
      enrollmentId,
      previousGrade,
      correctedGrade,
      trimmedReason,
      new Date().toISOString(),
    );
};

// カゴを再検査し、登録済み・受講不可の科目を外して通知用の科目名を返す。
export const cleanRestoredBasket = (
  connection: Database.Database,
): string[] => {
  const clean = connection.transaction(() => {
    const snapshot = readPlannerSnapshot(connection);
    const registeredIds = new Set(
      snapshot.currentEnrollments.map((enrollment) => enrollment.courseId),
    );
    const readName = connection.prepare<[string], { name: string }>(
      "SELECT name FROM courses WHERE id = ?",
    );
    const remove = connection.prepare<[string]>(
      "DELETE FROM course_basket WHERE course_id = ?",
    );
    const removedBasketCourseNames: string[] = [];

    for (const courseId of snapshot.basketCourseIds) {
      if (
        getCourseRestriction(courseId, snapshot) === null &&
        !registeredIds.has(courseId)
      ) {
        continue;
      }

      remove.run(courseId);
      removedBasketCourseNames.push(readName.get(courseId)?.name ?? courseId);
    }

    return removedBasketCourseNames;
  });

  return clean.immediate();
};