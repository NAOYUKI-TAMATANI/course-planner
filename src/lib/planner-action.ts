import type { PlannerSnapshot } from "../types/planners.js";

// Electronの接頭辞を除き、原因がない場合だけ補足文を使う。
export const getPlannerErrorMessage = (
  cause: unknown,
  fallback: string,
): string => {
  const message = cause instanceof Error
    ? cause.message
    : typeof cause === "string" ? cause : "";

  return message.trim().replace(
    /^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,
    "",
  ).trim() || fallback;
};

// 再取得に失敗した場合は、古いデータを最新として返さない。
export const readActionSnapshot = async (
  getSnapshot: () => Promise<PlannerSnapshot>,
): Promise<{ snapshot: PlannerSnapshot | null; error: string | null }> => {
  try {
    const snapshot = await getSnapshot();
    if (!snapshot) throw new Error("表示データが返されませんでした。");
    return { snapshot, error: null };
  } catch (cause) {
    console.error("表示データの再取得に失敗しました:", cause);
    return {
      snapshot: null,
      error: "最新の表示データを取得できませんでした。"
        + "アプリを開き直して状態を確認してください。\n"
        + getPlannerErrorMessage(cause, "原因を確認できませんでした。"),
    };
  }
};

export type PlannerActionOutcome<Result> =
  | {
      status: "saved";
      result: Result;
      snapshot: PlannerSnapshot;
      message: null;
    }
  | {
      status: "action-failed" | "refresh-failed";
      snapshot: PlannerSnapshot | null;
      message: string;
    };

// 保存の成否と再取得を区別する。完了後の通知は呼び出し側で行う。
export const executePlannerAction = async <Result,>(
  action: () => Promise<Result>,
  getSnapshot: () => Promise<PlannerSnapshot>,
): Promise<PlannerActionOutcome<Result>> => {
  let result: Result;
  try {
    result = await action();
  } catch (cause) {
    console.error("履修データの操作に失敗しました:", cause);
    const refreshed = await readActionSnapshot(getSnapshot);
    return {
      status: "action-failed",
      snapshot: refreshed.snapshot,
      message: [
        getPlannerErrorMessage(cause, "変更を反映できませんでした。"),
        refreshed.error,
      ].filter(Boolean).join("\n"),
    };
  }

  const refreshed = await readActionSnapshot(getSnapshot);
  if (refreshed.snapshot === null) {
    return {
      status: "refresh-failed",
      snapshot: null,
      message: "変更は保存されました。\n" + refreshed.error,
    };
  }

  return { status: "saved", result, snapshot: refreshed.snapshot, message: null };
};