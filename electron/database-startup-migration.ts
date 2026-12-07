import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { prepareRestoreCandidate } from "./database-restore.js";

type PreparedRestore = Awaited<ReturnType<typeof prepareRestoreCandidate>>;

// 起動時移行用のコピーを作り、切り替え直前まで元DBを排他管理する。
export const prepareStartupMigration = async (
  databasePath: string,
  dataDirectory: string,
) => {
  const source = new Database(databasePath, { fileMustExist: true, timeout: 1000 });
  const snapshotPath = join(dataDirectory, `.startup-${randomUUID()}.sqlite3`);
  let prepared: PreparedRestore | null = null;

  // 元DBの接続を閉じ、今回作った作業ファイルだけを片付ける。
  const discard = async (): Promise<void> => {
    const errors: unknown[] = [];
    try {
      if (source.open) source.close();
    } catch (cause) {
      errors.push(cause);
    }

    const results = await Promise.allSettled([
      prepared?.discard() ?? Promise.resolve(),
      ...["", "-wal", "-shm", "-journal"].map((suffix) =>
        rm(snapshotPath + suffix, { force: true }),
      ),
    ]);
    for (const result of results) {
      if (result.status === "rejected") errors.push(result.reason);
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, "起動時移行の作業ファイルを整理できませんでした。");
    }
  };

  try {
    source.pragma("trusted_schema = OFF");
    // 既存のWAL補助ファイルもSQLiteに認識させてから、排他管理へ切り替える。
    source.prepare("SELECT COUNT(*) FROM sqlite_schema").get();
    source.pragma("locking_mode = EXCLUSIVE");
    source.exec("BEGIN EXCLUSIVE; COMMIT;");

    // DELETE形式はロック中に原本を複写し、WAL等はSQLite経由で取り込む。
    if (source.pragma("journal_mode", { simple: true }) === "delete") {
      await copyFile(databasePath, snapshotPath, constants.COPYFILE_EXCL);
    } else {
      await source.backup(snapshotPath);
    }

    const snapshot = new Database(snapshotPath, { fileMustExist: true });
    try {
      if (snapshot.pragma("journal_mode = DELETE", { simple: true }) !== "delete") {
        throw new Error("移行用DBを単独のファイルにできませんでした。");
      }
    } finally {
      snapshot.close();
    }

    prepared = await prepareRestoreCandidate(snapshotPath, dataDirectory);

    return {
      ...prepared,
      // 元DBのWALはSQLite自身に整理させてから、ファイルの差し替えへ進む。
      releaseSource: (): void => {
        if (source.pragma("journal_mode = DELETE", { simple: true }) !== "delete") {
          throw new Error("元DBを切り替え可能な状態にできませんでした。");
        }
        source.close();
      },
      discard,
    };
  } catch (cause) {
    try {
      await discard();
    } catch (cleanupCause) {
      throw new AggregateError(
        [cause, cleanupCause],
        "起動時移行の準備と、作業ファイルの整理に失敗しました。",
      );
    }
    throw cause;
  }
};