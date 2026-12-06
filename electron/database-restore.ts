import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { constants, existsSync } from "node:fs";
import { createTables, SCHEMA_VERSION } from "./schema.js";
import { validateSchema } from "./schema-validation.js";
import { chmod, copyFile, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { cleanRestoredBasket } from "./planner-repository.js";
import { validateLegacyDatabase } from "./legacy-schema.js";
import { migrateLegacyToV3 } from "./legacy-migration.js";

type RestoreCandidateInfo = {
  version: number;
  yearLevel: number;
  quarter: number;
};

// 復元候補の検査：DB構造・整合性・現在の学期・版番号を確認する。
const validateRestoreData = (
  connection: Database.Database,
): Omit<RestoreCandidateInfo, "version"> => {
  validateSchema(connection);

  const currentTerm = connection
    .prepare<[], Omit<RestoreCandidateInfo, "version">>(`
        SELECT
          t.year_level AS yearLevel,
          t.quarter
        FROM student_settings AS s
        JOIN terms AS t ON t.id = s.current_term_id
        WHERE s.id = 1
      `)
    .get();

  if (!currentTerm) {
    throw new Error("バックアップに現在の学期が設定されていません。");
  }

  return currentTerm;
};

export const validateRestoreCandidate = (
  connection: Database.Database,
): RestoreCandidateInfo => {
  const version = connection.pragma("user_version", { simple: true });

  if (version !== SCHEMA_VERSION) {
    throw new Error(`このバックアップのスキーマ版（${version}）には対応していません。`);
  }

  return { version, ...validateRestoreData(connection) };
};

// 版2から版3への移行：旧構造の見本で検査し、作業用DBを更新する。
const createVersion2Reference = (reference: Database.Database): void => {
  createTables(reference);

  reference.exec(`
    DROP TRIGGER protect_finalized_enrollment_update;
    DROP TABLE grade_corrections;

    CREATE TRIGGER protect_finalized_enrollment_update
    BEFORE UPDATE ON enrollments
    WHEN OLD.status <> 'enrolled' AND (
      NEW.id IS NOT OLD.id OR NEW.course_id IS NOT OLD.course_id
      OR NEW.attempt_number IS NOT OLD.attempt_number OR NEW.term_id IS NOT OLD.term_id
      OR NEW.source_type IS NOT OLD.source_type OR NEW.source_id IS NOT OLD.source_id
      OR NEW.grade IS NOT OLD.grade OR NEW.draft_grade IS NOT OLD.draft_grade
      OR NEW.course_name_snapshot IS NOT OLD.course_name_snapshot
      OR NEW.units_snapshot IS NOT OLD.units_snapshot OR NEW.registered_at IS NOT OLD.registered_at
      OR NEW.confirmed_at IS NOT OLD.confirmed_at OR NEW.legacy_record IS NOT OLD.legacy_record
      OR (
        (NEW.status IS NOT OLD.status OR NEW.revoked_at IS NOT OLD.revoked_at)
        AND NOT (
          OLD.status = 'acquired' AND OLD.source_type <> 'course'
          AND NEW.status = 'recognition_revoked'
          AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
        )
      )
    )
    BEGIN
      SELECT RAISE(ABORT, '確定済みの履修・成績は変更できません');
    END;
  `);
};

export const migrateV2ToV3 = (
  workingCopy: Database.Database,
): RestoreCandidateInfo => {
  workingCopy.pragma("foreign_keys = ON");
  if (workingCopy.pragma("foreign_keys", { simple: true }) !== 1) {
    throw new Error("外部キー制約を有効にできませんでした");
  }

  const migrate = workingCopy.transaction(() => {
    if (workingCopy.pragma("user_version", { simple: true }) !== 2) {
      throw new Error("版2のDBを指定してください。");
    }

    validateSchema(workingCopy, createVersion2Reference);
    workingCopy.exec("DROP TRIGGER protect_finalized_enrollment_update");
    createTables(workingCopy);

    const currentTerm = validateRestoreData(workingCopy);
    workingCopy.pragma(`user_version = ${SCHEMA_VERSION}`);
    return { version: SCHEMA_VERSION, ...currentTerm };
  });

  return migrate.immediate();
};

type PreparedRestore = {
  workingPath: string;
  info: RestoreCandidateInfo;
  migrationBackupPath: string | null;
  removedBasketCourseNames: string[];
  discard: () => Promise<void>;
};

const sqliteSidecars = ["-wal", "-shm", "-journal"];

// 移行前の旧版DBをそのまま退避し、保存先を返す。
const saveBeforeMigration = async (
  workingPath: string,
  dataDirectory: string,
  version: 0 | 2 = 2,
): Promise<string> => {
  const directory = join(dataDirectory, "migration-backups");
  await mkdir(directory, { recursive: true });

  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const backupPath = join(directory, `before-v${version}-${stamp}-${randomUUID()}.sqlite3`);
  const temporaryPath = `${backupPath}.tmp`;

  try {
    await copyFile(workingPath, temporaryPath, constants.COPYFILE_EXCL);
    const file = await open(temporaryPath, "r+");
    try {
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporaryPath, backupPath);
    return backupPath;
  } finally {
    await rm(temporaryPath, { force: true });
  }
};

// 選択ファイルのコピーで検査・必要な移行・カゴ整理を行い、復元用データを準備する。
export const prepareRestoreCandidate = async (
  selectedPath: string,
  dataDirectory: string,
): Promise<PreparedRestore> => {
  const checkSidecars = () => {
    if (sqliteSidecars.some((suffix) => existsSync(selectedPath + suffix))) {
      throw new Error("補助ファイル付きのDBです。保存したバックアップを選んでください");
    }
  };

  const workingPath = join(dataDirectory, `.restore-${randomUUID()}.sqlite3`);
  const discard = async () => {
    for (const suffix of [...sqliteSidecars, ""]) {
      await rm(workingPath + suffix, { force: true });
    }
  };

  try {
    checkSidecars();
    await copyFile(selectedPath, workingPath, constants.COPYFILE_EXCL);
    checkSidecars();
    await chmod(workingPath, 0o600);

    const connection = new Database(workingPath, { fileMustExist: true });
    try {
      connection.pragma("trusted_schema = OFF");
      connection.pragma("foreign_keys = ON");

      if (connection.pragma("journal_mode", { simple: true }) !== "delete") {
        throw new Error("単体で保存したSQLiteバックアップを選んでください。");
      }

      const version = connection.pragma("user_version", { simple: true });
      let migrationBackupPath: string | null = null;
      let removedBasketCourseNames: string[] = [];

      if (version === 2) {
        validateSchema(connection, createVersion2Reference);
        migrationBackupPath = await saveBeforeMigration(workingPath, dataDirectory);
        migrateV2ToV3(connection);
      } else if (version === 0) {
        validateLegacyDatabase(connection);
        migrationBackupPath = await saveBeforeMigration(workingPath, dataDirectory, 0);
        removedBasketCourseNames = migrateLegacyToV3(connection);
      }

      const info = validateRestoreCandidate(connection);
      removedBasketCourseNames.push(...cleanRestoredBasket(connection));

      return {
        workingPath,
        info,
        migrationBackupPath,
        removedBasketCourseNames,
        discard,
      };
    } finally {
      connection.close();
    }
  } catch (cause) {
    await discard();
    throw cause;
  }
};