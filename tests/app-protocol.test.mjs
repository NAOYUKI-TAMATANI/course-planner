import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import test from "node:test";
import { isTrustedPageUrl, resolveAppFile } from "../dist-electron/electron/app-protocol.js";

test("本番の画面・JS・画面移動用データを出力フォルダー内へ対応付ける", () => {
  const root = resolve("out");
  for (const [urlPath, file] of [
    ["/", "index.html"],
    ["/grades", "grades.html"],
    ["/settings/", "settings.html"],
    ["/grades.txt?_rsc=test", "grades.txt"],
    ["/grades/__next.__PAGE__.txt", "grades/__next.__PAGE__.txt"],
    ["/_next/static/chunks/test.js", "_next/static/chunks/test.js"],
  ]) {
    assert.equal(resolveAppFile(root, "planner://app" + urlPath), join(root, file));
  }
});

test("別のホスト・認証情報・出力先の外側・windowsの特殊パスを拒否する", () => {
  for (const value of [
    "https://app/grades",
    "planner://app.evil/grades",
    "planner://user@app/grades",
    "planner://app:123/grades",
    "planner://app/%2f..%2f..%2fsecret",
    "planner://app/%5c..%5csecret",
    "planner://app/index.html:secret",
    "planner://app/%00",
    "planner://app/%ZZ",
  ]) {
    assert.equal(resolveAppFile(resolve("out"), value), null, value);
  }
});

test("開発用と本番用の画面を区別して許可する", () => {
  assert.equal(isTrustedPageUrl("planner://app/grades", true), true);
  assert.equal(isTrustedPageUrl("http://127.0.0.1:3000/grades", false), true);
  assert.equal(isTrustedPageUrl("planner://app/grades", false), false);
  assert.equal(isTrustedPageUrl("http://127.0.0.1:3000/grades", true), false);
  assert.equal(isTrustedPageUrl("http://127.0.0.1:3001", false), false);
  assert.equal(isTrustedPageUrl("not a URL", true), false);
});