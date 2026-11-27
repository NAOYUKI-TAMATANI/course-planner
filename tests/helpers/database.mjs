import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { closeDatabase, getDatabase, openDatabase } from "../../dist-electron/electron/database.js";

export const createTestDatabase = (t) => {
  const temporaryRoot = resolve(tmpdir());
  const directory = mkdtempSync(join(temporaryRoot, "course-planner-test-"));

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