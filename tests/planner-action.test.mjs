import assert from "node:assert/strict";
import test from "node:test";
import {
  executePlannerAction, getPlannerErrorMessage,
} from "../dist-electron/src/lib/planner-action.js";

test("操作エラーの理由を残し、Electronの接頭辞を取り除く", () => {
  const fallback = "変更を反映できませんでした。";

  assert.equal(getPlannerErrorMessage(
    new Error("Error invoking remote method 'basket:add': Error: 前提科目を取得していません。"),
    fallback,
  ), "前提科目を取得していません。");
  assert.equal(getPlannerErrorMessage(new Error("通常の理由"), fallback), "通常の理由");
  assert.equal(getPlannerErrorMessage("文字列の理由", fallback), "文字列の理由");
  assert.equal(getPlannerErrorMessage(new Error("  "), fallback), fallback);
  assert.equal(getPlannerErrorMessage(null, fallback), fallback);
});

test("操作成功後に最新データを取得し、保存結果とともに返す", async () => {
  const calls = [];
  const snapshot = { marker: "new" };

  const outcome = await executePlannerAction(
    async () => { calls.push("save"); return 123; },
    async () => { calls.push("refresh"); return snapshot; },
  );

  assert.deepEqual(calls, ["save", "refresh"]);
  assert.deepEqual(outcome, {
    status: "saved", result: 123, snapshot, message: null,
  });
});

test("操作が拒否された場合も再取得し、元の理由と最新データを返す", async (t) => {
  t.mock.method(console, "error", () => {});
  const calls = [];
  const snapshot = { marker: "updated elsewhere" };

  const outcome = await executePlannerAction(
    async () => {
      calls.push("save");
      throw new Error("Error invoking remote method 'basket:add': Error: 前提科目を取得していません。");
    },
    async () => { calls.push("refresh"); return snapshot; },
  );

  assert.deepEqual(calls, ["save", "refresh"]);
  assert.equal(outcome.status, "action-failed");
  assert.equal(outcome.snapshot, snapshot);
  assert.equal(outcome.message, "前提科目を取得していません。");
});

test("操作と再取得の両方が失敗した場合は、両方の理由を残して古いデータを返さない", async (t) => {
  t.mock.method(console, "error", () => {});

  const outcome = await executePlannerAction(
    async () => { throw new Error("この科目は履修登録済みです。"); },
    async () => { throw new Error("DBを読み取れません。"); },
  );

  assert.equal(outcome.status, "action-failed");
  assert.equal(outcome.snapshot, null);
  assert.match(outcome.message, /履修登録済み/);
  assert.match(outcome.message, /DBを読み取れません/);
  assert.match(outcome.message, /アプリを開き直して/);
});

test("保存後の再取得失敗を保存失敗と扱わず、保存処理も再実行しない", async (t) => {
  t.mock.method(console, "error", () => {});

  // 読み取り例外と、データが返らない場合の両方を確認する。
  for (const read of [
    async () => { throw new Error("読み取りに失敗しました。"); },
    async () => undefined,
  ]) {
    let saves = 0;
    const outcome = await executePlannerAction(
      async () => { saves++; },
      read,
    );

    assert.equal(saves, 1);
    assert.equal(outcome.status, "refresh-failed");
    assert.equal(outcome.snapshot, null);
    assert.match(outcome.message, /^変更は保存されました。/);
    assert.doesNotMatch(outcome.message, /変更を反映できませんでした/);
  }
});