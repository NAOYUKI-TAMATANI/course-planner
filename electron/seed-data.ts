import type Database from "better-sqlite3";

export const seedInitialData = (
  connection: Database.Database
): void => {
  const admissionYear = 2027;
  const admissionQuarter = 1;
  const maxTerms = 32;

  const requirementSetId = "requirements-2027-provisional";

  const insertRequirementSet = connection.prepare(`
    INSERT INTO requirement_sets (
      id,
      name,
      admission_year,
      faculty,
      total_units,
      source_title,
      provisional
    )
    VALUES (
      @id,
      '2027年度 暫定卒業要件',
      @admissionYear,
      '情報マネジメント学部',
      124,
      '共有HTML由来・入学後資料で確認予定',
      1
    )
    ON CONFLICT(id) DO NOTHING
  `);

  const insertTerm = connection.prepare(`
    INSERT INTO terms (
      id, term_no, academic_year, quarter, year_level, closed_at
    )
    VALUES (
      @id, @termNo, @academicYear, @quarter, @yearLevel, NULL
    )
    ON CONFLICT(id) DO NOTHING
    `);

  const insertStudentSetting = connection.prepare(`
      INSERT INTO student_settings (
        id,
        admission_year,
        admission_quarter,
        current_term_id,
        max_terms,
        requirement_set_id,
        term_reference_units,
        annual_reference_units
        )
        VALUES(
        1,
        @admissionYear,
        @admissionQuarter,
        1,
        @maxTerms,
        @requirementSetId,
        15,
        46
      )
      ON CONFLICT(id) DO NOTHING
    `);

  const seed = connection.transaction(() => {
    for (let termNo = 1; termNo <= maxTerms; termNo += 1) {
      const termOffset = termNo - 1;
      const quarterOffset = admissionQuarter - 1 + termOffset;

      const academicYear =
        admissionYear + Math.floor(quarterOffset / 4);

      const quarter = (quarterOffset % 4) + 1;
      const yearLevel = Math.floor(termOffset / 4) + 1;

      insertTerm.run({
        id: termNo,
        termNo: termNo,
        academicYear: academicYear,
        quarter: quarter,
        yearLevel: yearLevel,
      });
    }

    insertRequirementSet.run({
      id: requirementSetId,
      admissionYear: admissionYear,
    });

    insertStudentSetting.run({
      admissionYear: admissionYear,
      admissionQuarter: admissionQuarter,
      maxTerms: maxTerms,
      requirementSetId: requirementSetId,
    });
  });

  seed();
};