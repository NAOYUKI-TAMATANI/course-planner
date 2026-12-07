import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import { reportStartupError } from "../dist-electron/electron/startup-error.js";

// 通知内容を受け取り、テスト専用フォルダーだけでログ保存を検証する。
const setup = (t) => {
  const temporaryRoot = resolve(tmpdir());
  const prefix = "course-planner-startup-error-";
  const directory = mkdtempSync(join(temporaryRoot, prefix));
  const dialogs = [];

  t.after(() => {
    const target = resolve(directory);
    assert.equal(dirname(target), temporaryRoot);
    assert.ok(basename(target).startsWith(prefix));
    rmSync(target, { recursive: true, force: true });
  });

  t.mock.method(console, "error", () => {});
  const services = {
    getDataDirectory: () => directory,
    getVersion: () => "test-version",
    showErrorBox: (title, content) => dialogs.push({ title, content }),
  };

  return { directory, dialogs, services };
};

test("起動失敗の原因・退避先を通知し、ログを追記して保存する", (t) => {
  const { directory, dialogs, services } = setup(t);
  const backupPath = join(directory, "migration-backups", "before-v2-test.sqlite3");
  const cause = new AggregateError(
    [
      new Error("DB移行に失敗しました。"),
      new Error("切り戻しに失敗しました。", {
        cause: new Error("アクセスが拒否されました。"),
      }),
    ],
    `原本の退避先は ${backupPath} です。`,
  );

  reportStartupError(cause, services);

  assert.equal(dialogs.length, 1);
  for (const text of [
    "DB移行に失敗しました。",
    "切り戻しに失敗しました。",
    "アクセスが拒否されました。",
    backupPath,
    join(directory, "course-planner.sqlite3"),
    join(directory, "logs", "startup-error.log"),
  ]) {
    assert.ok(dialogs[0].content.includes(text), text);
  }

  reportStartupError(new Error("2回目の起動失敗"), services);
  const log = readFileSync(join(directory, "logs", "startup-error.log"), "utf8");
  assert.match(log, /version=test-version/);
  assert.match(log, /AggregateError/);
  assert.match(log, /DB移行に失敗しました/);
  assert.match(log, /アクセスが拒否されました/);
  assert.match(log, /2回目の起動失敗/);
});

test("ログを保存できなくても、元の原因と保存失敗を通知する", (t) => {
  const { directory, dialogs, services } = setup(t);
  writeFileSync(join(directory, "logs"), "フォルダーではなく通常のファイル");

  assert.doesNotThrow(() =>
    reportStartupError(new Error("未対応のスキーマ版です。"), services),
  );

  assert.equal(dialogs.length, 1);
  assert.match(dialogs[0].content, /未対応のスキーマ版です/);
  assert.match(dialogs[0].content, /エラーログを保存できませんでした/);
});

test("データ保存先を取得できなくても、起動エラーを通知する", (t) => {
  const { directory, dialogs, services } = setup(t);
  services.getDataDirectory = () => {
    throw new Error("保存先を取得できません。");
  };

  assert.doesNotThrow(() =>
    reportStartupError(new Error("起動準備に失敗しました。"), services),
  );

  assert.equal(dialogs.length, 1);
  assert.match(dialogs[0].content, /起動準備に失敗しました/);
  assert.match(dialogs[0].content, /データ保存先を取得できませんでした/);
  assert.deepEqual(readdirSync(directory), []);
});