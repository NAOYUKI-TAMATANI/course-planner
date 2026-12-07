import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "node:util";

type StartupErrorServices = {
  getDataDirectory: () => string;
  getVersion: () => string;
  showErrorBox: (title: string, content: string) => void;
};

// 切り戻し失敗などの複数の原因も、重複や循環を避けて表示用にまとめる。
const describeError = (cause: unknown): string => {
  const pending: unknown[] = [cause];
  const seen = new Set<unknown>();
  const messages: string[] = [];

  while (pending.length > 0 && messages.length < 10) {
    const current = pending.shift();
    if (seen.has(current)) continue;
    seen.add(current);

    if (current instanceof Error) {
      messages.push(current.message || current.name);
      if (current instanceof AggregateError) {
        pending.push(...current.errors.slice(0, 10));
      }
      if (current.cause !== undefined) pending.push(current.cause);
    } else {
      messages.push(typeof current === "string" ? current : "詳細不明のエラーです。");
    }
  }

  return [...new Set(messages)].join("\n");
};

// 起動失敗の原因を記録し、データと退避ファイルの確認先を画面へ知らせる。
export const reportStartupError = (
  cause: unknown,
  services: StartupErrorServices,
): void => {
  console.error("[App] 起動に失敗しました:", cause);
  let dataDirectory: string | null = null;
  let logMessage: string;

  // 終了前に書き終えるため同期保存し、保存に失敗しても通知は続ける。
  try {
    dataDirectory = services.getDataDirectory();
    const logDirectory = join(dataDirectory, "logs");
    const logPath = join(logDirectory, "startup-error.log");
    mkdirSync(logDirectory, { recursive: true });
    appendFileSync(
      logPath,
      `[${new Date().toISOString()}] version=${services.getVersion()}\n`
        + inspect(cause, { depth: 8, customInspect: false }) + "\n\n",
      "utf8",
    );
    logMessage = `エラーログ:\n${logPath}`;
  } catch (logCause) {
    console.error("起動エラーログの保存に失敗しました。", logCause);
    logMessage = `エラーログを保存できませんでした。\n${describeError(logCause)}`;
  }

  const locations = dataDirectory === null
    ? "データ保存先を取得できませんでした。"
    : `データ保存先:\n${join(dataDirectory, "course-planner.sqlite3")}\n\n`
      + `移行前バックアップの確認先（存在する場合）:\n${join(dataDirectory, "migration-backups")}`;

  // ログの保存結果も表示し、DBの状態を断定せずに確認先を案内する。
  try {
    services.showErrorBox(
      "履修管理アプリを起動できませんでした",
      [
        `原因:\n${describeError(cause)}`,
        "DBやバックアップを削除せず、この画面の内容を控えてください。",
        locations,
        logMessage,
      ].join("\n\n"),
    );
  } catch (dialogCause) {
    console.error("起動エラー画面の表示に失敗しました。", dialogCause);
  }
};