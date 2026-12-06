import type Database from "better-sqlite3";

// DB構造の現在の版番号。起動時の互換性確認や移行判断に使う。
export const SCHEMA_VERSION = 3;

// 科目・履修・成績・卒業要件などの保存先と、重複防止・履歴保護のルールを作成する。
export const createTables = (database: Database.Database): void => {
  database.exec(`
  -- 取り込み元・日時・件数など、データの取り込み履歴を保存する。
    CREATE TABLE IF NOT EXISTS import_batches (
      id TEXT NOT NULL PRIMARY KEY,
      source_name TEXT NOT NULL,
      source_hash TEXT,
      imported_at TEXT NOT NULL,
      imported_count INTEGER NOT NULL CHECK (imported_count >= 0),
      excluded_count INTEGER NOT NULL CHECK (excluded_count >= 0)
    );

  -- 科目名・単位数・区分・最低履修年次など、科目の基本情報を保存する。
    CREATE TABLE IF NOT EXISTS courses (
      id TEXT NOT NULL PRIMARY KEY,
      course_code TEXT UNIQUE,
      name TEXT NOT NULL,
      faculty TEXT NOT NULL,
      category TEXT NOT NULL,
      major_category TEXT NOT NULL,
      subcategory TEXT NOT NULL,
      units INTEGER NOT NULL CHECK (UNITS > 0),
      minimum_year INTEGER NOT NULL CHECK (minimum_year BETWEEN 1 AND 8),
      method TEXT NOT NULL,
      grad_bucket TEXT NOT NULL,
      active INTEGER NOT NULL CHECK (active in(0, 1)),
      offerings_confirmed INTEGER NOT NULL
        CHECK (offerings_confirmed IN (0, 1)),
      import_batch_id TEXT
        REFERENCES import_batches(id) ON DELETE RESTRICT
    );

  -- 各科目が開講されるQを保存する。
    CREATE TABLE IF NOT EXISTS course_offerings (
      course_id TEXT NOT NULL
        REFERENCES courses(id) ON DELETE RESTRICT,
      quarter INTEGER NOT NULL CHECK (quarter BETWEEN 1 AND 4),
      PRIMARY KEY (course_id, quarter)
    );

  -- 履修に必要な前提科目と、条件のグループ番号を保存する。
    CREATE TABLE IF NOT EXISTS course_prerequisites (
      course_id TEXT NOT NULL
        REFERENCES courses(id) ON DELETE RESTRICT,
      prerequisite_id TEXT NOT NULL
        REFERENCES courses(id) ON DELETE RESTRICT,
      group_no INTEGER NOT NULL CHECK (group_no > 0),
      CHECK (course_id <> prerequisite_id),
      PRIMARY KEY (course_id, group_no, prerequisite_id)
    );

  -- 学期番号・年度・年次・Qと、学期の確定日時を保存する。
    CREATE TABLE IF NOT EXISTS terms (
      id INTEGER PRIMARY KEY,
      term_no INTEGER NOT NULL UNIQUE
        CHECK (term_no BETWEEN 1 AND 32),
      academic_year INTEGER NOT NULL,
      quarter INTEGER NOT NULL
        CHECK (quarter BETWEEN 1 AND 4),
      year_level INTEGER NOT NULL
        CHECK (year_level BETWEEN 1 AND 8),
      closed_at TEXT,
      UNIQUE (academic_year, quarter)
    );

  -- 卒業要件一式の名前・適用する入学年度・必要総単位数を保存する。
    CREATE TABLE IF NOT EXISTS requirement_sets (
      id TEXT NOT NULL PRIMARY KEY,
      name TEXT NOT NULL,
      admission_year INTEGER NOT NULL,
      faculty TEXT NOT NULL,
      total_units INTEGER NOT NULL CHECK (total_units > 0),
      source_title TEXT NOT NULL,
      provisional INTEGER NOT NULL CHECK (provisional IN (0, 1))
    );

  -- 区分ごとの必要単位数と、卒業要件の判定・表示用の情報を保存する。
    CREATE TABLE IF NOT EXISTS graduation_requirements (
      id TEXT NOT NULL PRIMARY KEY,
      set_id TEXT NOT NULL
        REFERENCES requirement_sets(id) ON DELETE RESTRICT,
      rule_key TEXT NOT NULL,
      major_label TEXT NOT NULL,
      category_label TEXT NOT NULL,
      required_units INTEGER NOT NULL CHECK (required_units > 0),
      note TEXT NOT NULL,
      badge TEXT NOT NULL,
      kind TEXT NOT NULL
        CHECK (kind IN ('total', 'category', 'core', 'field', 'free')),
      sort_order INTEGER NOT NULL,
      parent_id TEXT
        REFERENCES graduation_requirements(id) ON DELETE RESTRICT,
      display_row INTEGER NOT NULL CHECK (display_row IN (0, 1)),
      UNIQUE (set_id, rule_key)
    );

  -- 卒業要件の区分と、その対象になる科目を対応付ける。
    CREATE TABLE IF NOT EXISTS requirement_courses (
      requirement_id TEXT NOT NULL
        REFERENCES graduation_requirements(id) ON DELETE RESTRICT,
      course_id TEXT NOT NULL
        REFERENCES courses(id) ON DELETE RESTRICT,
      PRIMARY KEY (requirement_id, course_id)
    );

  -- 資格・編入などの単位認定元と、その有効・無効を保存する。
    CREATE TABLE IF NOT EXISTS credit_sources (
      id TEXT NOT NULL PRIMARY KEY,
      kind TEXT NOT NULL
        CHECK (kind IN ('qualification', 'transfer', 'other')),
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      UNIQUE (id, kind)
    );

  -- 認定元と、N評価で認定する科目を対応付ける。
    CREATE TABLE IF NOT EXISTS credit_source_courses (
      source_id TEXT NOT NULL
        REFERENCES credit_sources(id) ON DELETE RESTRICT,
      course_id TEXT NOT NULL
        REFERENCES courses (id) ON DELETE RESTRICT,
      PRIMARY KEY (source_id, course_id)
    );

	-- 履修中・取得済み・F評価・認定取消の記録と、当時の科目名・単位数を保存する。
    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY,
      course_id TEXT NOT NULL
        REFERENCES courses (id) ON DELETE RESTRICT,
      attempt_number INTEGER CHECK (attempt_number > 0),
      term_id INTEGER
        REFERENCES terms (id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL
        CHECK ( source_type IN ('course', 'qualification', 'transfer', 'other')),
      source_id TEXT,
      status TEXT NOT NULL
        CHECK (status IN('enrolled', 'acquired', 'failed', 'recognition_revoked')),
      draft_grade TEXT
        CHECK (draft_grade IS NULL OR draft_grade IN ('S', 'A', 'B', 'C', 'N', 'F')),
      grade TEXT
        CHECK (grade IS NULL OR grade IN ('S', 'A', 'B', 'C', 'N', 'F')),
      course_name_snapshot TEXT NOT NULL,
      units_snapshot INTEGER NOT NULL CHECK (units_snapshot > 0),
      registered_at TEXT,
      confirmed_at TEXT,
      revoked_at TEXT,
      legacy_record INTEGER NOT NULL CHECK (legacy_record IN (0, 1)),

      FOREIGN KEY (source_id, source_type)
        REFERENCES credit_sources(id, kind) ON DELETE RESTRICT,
        
      CHECK (
        (
          source_type = 'course'
          AND source_id IS NULL
          AND attempt_number IS NOT NULL
          AND status IN ('enrolled', 'acquired', 'failed')
          AND (term_id IS NOT NULL OR legacy_record = 1)
        )
        OR
        (
          source_type <> 'course'
          AND source_id IS NOT NULL
          AND attempt_number IS NULL
          AND status IN ('acquired', 'recognition_revoked')
          AND grade IS NOT NULL
          AND grade = 'N'
          AND draft_grade IS NULL
        )
      ),

      CHECK (
        (
          status = 'enrolled'
          AND source_type = 'course'
          AND grade IS NULL
          AND confirmed_at IS NULL
          AND revoked_at IS NULL
        )
        OR
        (
          status = 'acquired'
          AND grade IS NOT NULL
          AND grade IN ('S', 'A', 'B', 'C', 'N')
          AND draft_grade IS NULL
          AND revoked_at IS NULL
          AND (confirmed_at IS NOT NULL OR legacy_record = 1)
        )
        OR
        (
          status = 'failed'
          AND source_type = 'course'
          AND grade IS NOT NULL
          AND grade = 'F'
          AND draft_grade IS NULL
          AND revoked_at IS NULL
          AND (confirmed_at IS NOT NULL OR legacy_record = 1)
        )
        OR
        (
          status = 'recognition_revoked'
          AND source_type <> 'course'
          AND grade IS NOT NULL
          AND grade= 'N'
          AND draft_grade IS NULL
          AND revoked_at IS NOT NULL
          AND (confirmed_at IS NOT NULL OR legacy_record = 1)
        )
      ),
      CHECK (registered_at IS NOT NULL OR legacy_record = 1)
    );

  -- 入学年度・現在の学期・在籍上限・適用する卒業要件など、利用者の設定を保存する。
    CREATE TABLE IF NOT EXISTS student_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      admission_year INTEGER NOT NULL,
      admission_quarter INTEGER NOT NULL
        CHECK (admission_quarter BETWEEN 1 AND 4),
      current_term_id INTEGER NOT NULL
        REFERENCES terms(id) ON DELETE RESTRICT,
      max_terms INTEGER NOT NULL CHECK (max_terms = 32),
      requirement_set_id TEXT NOT NULL
        REFERENCES requirement_sets(id) ON DELETE RESTRICT,
      term_reference_units INTEGER NOT NULL
        CHECK (term_reference_units > 0),
      annual_reference_units INTEGER NOT NULL
        CHECK (annual_reference_units > 0)
    );

  -- 履修登録前に選んだ科目と、カゴへ追加した日時を保存する。
    CREATE TABLE IF NOT EXISTS course_basket (
      course_id TEXT NOT NULL PRIMARY KEY
        REFERENCES courses(id) ON DELETE RESTRICT,
      added_at TEXT NOT NULL
    );

  -- 確定済み成績の訂正前後の評価・理由・日時を履歴として保存する。
    CREATE TABLE IF NOT EXISTS grade_corrections (
      id INTEGER PRIMARY KEY,
      enrollment_id INTEGER NOT NULL
        REFERENCES enrollments(id) ON DELETE RESTRICT,
      previous_grade TEXT NOT NULL
        CHECK (previous_grade IN ('S', 'A', 'B', 'C', 'N')),
      corrected_grade TEXT NOT NULL
        CHECK (
          corrected_grade IN ('S', 'A', 'B', 'C', 'N')
          AND corrected_grade <> previous_grade
        ),
      reason TEXT NOT NULL
        CHECK (length(trim(reason)) BETWEEN 1 AND 500),
      corrected_at TEXT NOT NULL
        CHECK (length(corrected_at) > 0)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS enrollment_one_active_course
      ON enrollments(course_id)
      WHERE status IN ('enrolled', 'acquired');

    CREATE UNIQUE INDEX IF NOT EXISTS enrollment_attempt_number
      ON enrollments(course_id, attempt_number)
      WHERE source_type = 'course';

    CREATE INDEX IF NOT EXISTS enrollment_history_lookup
      ON enrollments(course_id, term_id, id);

    CREATE INDEX IF NOT EXISTS enrollment_acquired_order
      ON enrollments(status, term_id, confirmed_at, id);

    CREATE INDEX IF NOT EXISTS enrollment_source_lookup
      ON enrollments(source_id);

    CREATE INDEX IF NOT EXISTS prerequisite_reverse_lookup
      ON course_prerequisites(prerequisite_id);

    CREATE INDEX IF NOT EXISTS requirement_course_lookup
      ON requirement_courses(course_id);

    CREATE INDEX IF NOT EXISTS grade_correction_enrollment_order
      ON grade_corrections(enrollment_id, id);

    CREATE TRIGGER IF NOT EXISTS protect_finalized_enrollment_delete
    BEFORE DELETE ON enrollments
    WHEN OLD.status <> 'enrolled'
    BEGIN
      SELECT RAISE(ABORT, '確定済みの履修・成績は削除できません');
    END;

    CREATE TRIGGER IF NOT EXISTS protect_grade_correction_update
    BEFORE UPDATE ON grade_corrections
    BEGIN
      SELECT RAISE(ABORT, '成績訂正の履歴は変更できません');
    END;

    CREATE TRIGGER IF NOT EXISTS protect_grade_correction_delete
    BEFORE DELETE ON grade_corrections
    BEGIN
      SELECT RAISE(ABORT, '成績訂正の履歴は削除できません');
    END;

    CREATE TRIGGER IF NOT EXISTS validate_grade_correction
    BEFORE INSERT ON grade_corrections
    WHEN NOT EXISTS (
      SELECT 1
      FROM enrollments
      WHERE id = NEW.enrollment_id
        AND source_type = 'course'
        AND status = 'acquired'
        AND grade = NEW.previous_grade
    )
    BEGIN
      SELECT RAISE (
      ABORT,
      '訂正対象の成績が変更されたか、訂正できない記録です'
      );
    END;

    CREATE TRIGGER IF NOT EXISTS apply_grade_correction
    AFTER INSERT ON grade_corrections
    BEGIN
      UPDATE enrollments
      SET grade = NEW.corrected_grade
      WHERE id = NEW.enrollment_id;
    END;

    CREATE TRIGGER IF NOT EXISTS protect_finalized_enrollment_update
    BEFORE UPDATE ON enrollments
    WHEN OLD.status <> 'enrolled'
      AND (
        NEW.id IS NOT OLD.id
        OR NEW.course_id IS NOT OLD.course_id
        OR NEW.attempt_number IS NOT OLD.attempt_number
        OR NEW.term_id IS NOT OLD.term_id
        OR NEW.source_type IS NOT OLD.source_type
        OR NEW.source_id IS NOT OLD.source_id
        OR NEW.draft_grade IS NOT OLD.draft_grade
        OR NEW.course_name_snapshot IS NOT OLD.course_name_snapshot
        OR NEW.units_snapshot IS NOT OLD.units_snapshot
        OR NEW.registered_at IS NOT OLD.registered_at
        OR NEW.confirmed_at IS NOT OLD.confirmed_at
        OR NEW.legacy_record IS NOT OLD.legacy_record
        OR (
          (
            NEW.grade IS NOT OLD.grade
            OR NEW.status IS NOT OLD.status
            OR NEW.revoked_at IS NOT OLD.revoked_at
          )
          AND NOT (
            (
              OLD.status = 'acquired'
              AND OLD.source_type <> 'course'
              AND NEW.status = 'recognition_revoked'
              AND NEW.grade IS OLD.grade
              AND OLD.revoked_at IS NULL
              AND NEW.revoked_at IS NOT NULL
            )
            OR (
              OLD.source_type = 'course'
              AND OLD.status = 'acquired'
              AND NEW.grade IS NOT OLD.grade
              AND NEW.status = 'acquired'
              AND NEW.revoked_at IS NULL
              AND EXISTS (
                SELECT 1
                FROM grade_corrections AS c
                WHERE c.enrollment_id = OLD.id
                  AND c.previous_grade = OLD.grade
                  AND c.corrected_grade = NEW.grade
                  AND c.id = (
                    SELECT MAX(id)
                    FROM grade_corrections
                    WHERE enrollment_id = OLD.id
                  )
                )
              )
            )
          )
        )
    BEGIN
      SELECT RAISE(ABORT, '確定済みの履修・成績は変更できません');
    END;
  `);
}