import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { closeDatabase, getDatabase, openDatabase } from "../../dist-electron/electron/database.js";

// 一時フォルダーにテスト専用DBを作成し、接続と保存先を返す。
export const createTestDatabase = (t) => {
  const temporaryRoot = resolve(tmpdir());
  const directory = mkdtempSync(join(temporaryRoot, "course-planner-test-"));

  // テスト後にDBを閉じ、削除先を確認して一時フォルダーを片付ける。
  t.after(() => {
    closeDatabase();

    const target = resolve(directory);
    if (
      dirname(target) !== temporaryRoot ||
      !basename(target).startsWith("course-planner-test-")
    ) {
      throw new Error("テスト用DBの削除先を確認できませんでした。");
    }

    rmSync(target, { recursive: true, force: true });
  });

  openDatabase(directory);
  return { connection: getDatabase(), directory };
};