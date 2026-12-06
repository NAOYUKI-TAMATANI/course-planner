import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { SCHEMA_VERSION } from "./schema.js";
import { validateSchema } from "./schema-validation.js";
import { statSync } from "node:fs";

// 使用中のDBへの上書きを防ぎ、一時ファイルで作成・検査したバックアップを保存する。
export const writeDatabaseBackup = async (
  source: Database.Database,
  destinationPath: string,
): Promise<void> => {

  const selectedFile = statSync(destinationPath, {
    bigint: true,
    throwIfNoEntry: false,
  });

  if (!source.memory && selectedFile) {
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      const activeFile = statSync(source.name + suffix, {
        bigint: true,
        throwIfNoEntry: false,
      });

      if (
        activeFile &&
        activeFile.dev === selectedFile.dev &&
        activeFile.ino === selectedFile.ino
      ) {
        throw new Error("使用中のDBや補助ファイルは保存先に選べません。");
      }
    }
  }


  const temporaryPath = join(
    dirname(destinationPath),
    `.course-planner-${randomUUID()}.tmp`,
  );

  try {
    await source.backup(temporaryPath);

    const backup = new Database(temporaryPath, { fileMustExist: true });
    try {
      const journalMode = backup.pragma("journal_mode = DELETE", { simple: true });
      if (journalMode !== "delete") {
        throw new Error("バックアップを単独のファイルにできませんでした。");
      }

      const version = backup.pragma("user_version", { simple: true });
      if (version !== SCHEMA_VERSION) {
        throw new Error(`バックアップのスキーマ版が一致しません（${version}）。`);
      }

      validateSchema(backup);
    } finally {
      backup.close();
    }

    await rename(temporaryPath, destinationPath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
};

const backupPatterns = {
  auto: /^auto-\d{8}T\d{9}Z-[0-9a-f-]{36}\.sqlite3$/i,
  migration: /^before-v[02]-\d{8}T\d{9}Z-[0-9a-f-]{36}\.sqlite3$/i,
  restore: /^before-restore-\d{8}T\d{9}Z-[0-9a-f-]{36}\.sqlite3$/i,
  catalog: /^before-catalog-\d{8}T\d{9}Z-[0-9a-f-]{36}\.sqlite3$/i,
};

type BackupKind = keyof typeof backupPatterns;

// ファイル名と保存先フォルダーから、アプリ管理用のバックアップか判定する。
export const isManagedBackupPath = (
  filePath: string,
  dataDirectory: string,
): boolean => {
  for (const kind of ["auto", "migration", "restore", "catalog"] as const) {
    if (!backupPatterns[kind].test(basename(filePath))) {
      continue;
    }

    const managedDirectory = statSync(join(dataDirectory, `${kind}-backups`), {
      bigint: true,
      throwIfNoEntry: false,
    });
    if (!managedDirectory) {
      continue;
    }

    const selectedDirectory = statSync(dirname(filePath), { bigint: true });
    if (
      selectedDirectory.dev === managedDirectory.dev &&
      selectedDirectory.ino === managedDirectory.ino
    ) {
      return true;
    }
  }
  return false;
};

// 今回のファイルと、ほかの最新1件を残し、同種の古いバックアップを削除する。
export const pruneBackupHistory = async (
  latestPath: string,
  kind: BackupKind,
): Promise<void> => {
  const fileName = basename(latestPath);
  if (!backupPatterns[kind].test(fileName) || !statSync(latestPath).isFile()) {
    throw new Error("整理対象の退避ファイルを確認できませんでした。");
  }

  const directory = dirname(latestPath);
  const entries = await readdir(directory, { withFileTypes: true });
  const olderBackups = entries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name !== fileName &&
        backupPatterns[kind].test(entry.name),
    )
    .map((entry) => ({
      name: entry.name,
      timestamp: entry.name.match(/\d{8}T\d{9}Z/)?.[0] ?? "",
    }))
    .sort((left, right) =>
      right.timestamp.localeCompare(left.timestamp) ||
      right.name.localeCompare(left.name),
    );

  for (const olderFile of olderBackups.slice(1)) {
    await rm(join(directory, olderFile.name), { force: true });
  }
};

// 日時と識別子を付けて自動保存し、古いバックアップも整理する。
export const writeAutomaticBackup = async (
  source: Database.Database,
  directory: string,
): Promise<void> => {
  await mkdir(directory, { recursive: true });

  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const fileName = `auto-${stamp}-${randomUUID()}.sqlite3`;
  const filePath = join(directory, fileName);
  await writeDatabaseBackup(source, filePath);
  await pruneBackupHistory(filePath, "auto");
};