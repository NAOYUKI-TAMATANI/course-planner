import type Database from "better-sqlite3";
import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { CatalogImportRequest, CatalogImportResult } from "../src/types/desktop-api.js";
import { parseCatalogImport } from "../src/lib/catalog-import.js";
import { readArray, readObject, readText } from "../src/lib/catalog-import-values.js";
import { readCatalogImportContext } from "./catalog-import-context.js";
import { prepareCatalogImportPlan } from "./catalog-import-plan.js";
import { commitCatalogImport } from "./catalog-import-write.js";
import { pruneBackupHistory, writeDatabaseBackup } from "./database-backup.js";

// 画面からの取込要求を検査し、JSON・選択内容・確認時の識別値を読み取る。
const readRequest = (value: unknown) => {
  const row = readObject(value, "取込要求", [
    "bytes", "expectedRevision", "choices",
  ]);

  if (
    !(row.bytes instanceof Uint8Array)
    || row.bytes.byteLength === 0
    || row.bytes.byteLength > 5_000_000
  ) {
    throw new Error("5MB以内のJSONファイルを指定してください。");
  }

  const bytes = Buffer.from(row.bytes);
  const revision = readText(row.expectedRevision, "確認時の状態", false, 64);

  if (!/^[0-9a-f]{64}$/.test(revision)) {
    throw new Error("確認時の状態が正しくありません。ファイルを選び直してください。");
  }

  const choices: CatalogImportRequest["choices"] = readArray(
    row.choices, "科目の対応先", 5000,
  ).map((value, index) => {
    const choice = readObject(value, `対応先[${index}]`, [
      "importKey", "action", "courseId",
    ]);
    const action = (["existing", "new", "skip"] as const)
      .find((candidate) => candidate === choice.action);

    if (action === undefined) {
      throw new Error("科目の対応方法が正しくありません。");
    }

    return {
      importKey: readText(choice.importKey, "科目キー"),
      action,
      courseId: choice.courseId === null
        ? null : readText(choice.courseId, "既存科目ID"),
    };
  });

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("UTF-8のJSONファイルを指定してください。");
  }

  return {
    data: parseCatalogImport(text),
    choices,
    revision,
    sourceHash: createHash("sha256").update(bytes).digest("hex"),
  };
};

// 更新計画を検査し、更新前のバックアップを保存してから取り込みを反映する。
export const importCatalogWithBackup = async (
  connection: Database.Database,
  dataDirectory: string,
  request: unknown,
): Promise<CatalogImportResult> => {
  const { data, choices, revision, sourceHash } = readRequest(request);
  const context = readCatalogImportContext(connection);

  if (context.revision !== revision) {
    throw new Error("確認後にデータが変更されました。ファイルを選び直してください。");
  }
  prepareCatalogImportPlan(data, context, choices);

  const directory = join(dataDirectory, "catalog-backups");
  await mkdir(directory, { recursive: true });

  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const backupPath = join(
    directory,
    `before-catalog-${stamp}-${randomUUID()}.sqlite3`,
  );

  await writeDatabaseBackup(connection, backupPath);

  const result = commitCatalogImport(
    connection, data, choices, revision, sourceHash,
  );

  // 更新後のバックアップ整理に失敗した場合は、警告として結果に添える。
  let warning: string | null = null;
  try {
    await pruneBackupHistory(backupPath, "catalog");
  } catch (cause) {
    console.error("科目更新前のバックアップ整理に失敗しました。", cause);
    warning = "科目情報は更新しましたが、古いバックアップの整理に失敗しました。";
  }

  return { ...result, backupPath, warning };
};