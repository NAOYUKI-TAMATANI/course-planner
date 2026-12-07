"use client";

import { createContext, useContext, useEffect, useState, useRef, useCallback, type ReactNode } from "react";
import type { CorrectionGrade, Grade, PlannerSnapshot, QualificationDisableResult } from "@/types/planners";
import type {
  AdvanceTermResponse, CoursePlannerApi, RestoreBackupResult, CatalogImportRequest, CatalogImportResult,
} from "@/types/desktop-api";
import { usePathname } from "next/navigation";
import { executePlannerAction, getPlannerErrorMessage, readActionSnapshot } from "@/lib/planner-action";

type PlannerState = {
  snapshot: PlannerSnapshot | null;
  isLoading: boolean;
  error: string | null;
};

type PlannerContextValue = PlannerState & {
  isSaving: boolean;
  actionError: string | null;
  clearActionError: () => void;
  toggleBasketCourse: (courseId: string) => Promise<void>;
  submitBasket: () => Promise<void>;
  clearBasket: () => Promise<void>;
  cancelEnrollment: (
    enrollmentId: number,
    onSuccess?: (grantedCourseNames: string[]) => void,
  ) => Promise<void>;
  saveDraftGrade: (enrollmentId: number, grade: Grade) => Promise<void>;
  advanceTerm: (
    onSuccess: (
      result: AdvanceTermResponse,
      updatedSnapshot: PlannerSnapshot,
    ) => void,
  ) => Promise<void>;
  setQualificationEnabled: (
    sourceId: string,
    enabled: boolean,
    onSuccess: (result: string[] | QualificationDisableResult) => void,
  ) => Promise<void>;
  correctGrade: (
    enrollmentId: number,
    previousGrade: CorrectionGrade,
    correctedGrade: CorrectionGrade,
    reason: string,
    onSuccess: () => void,
  ) => Promise<void>;
  restoreBackup: () => Promise<RestoreBackupResult | null>;
  importCatalog: (
    request: CatalogImportRequest,
  ) => Promise<CatalogImportResult>;
};

type PlannerProviderProps = {
  children: ReactNode;
};

const PlannerContext = createContext<PlannerContextValue | null>(null);

// 履修データと読み込み・保存状態を管理し、配下の画面へ共有する。
export const PlannerProvider = ({ children }: PlannerProviderProps) => {
  const [state, setState] = useState<PlannerState>({
    snapshot: null,
    isLoading: true,
    error: null,
  });

  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const pathname = usePathname();
  const errorVersion = useRef(0);
  const [actionIssue, setActionIssue] = useState<{
    pathname: string | null;
    message: string;
  } | null>(null);

  // 別の画面に属するエラーは破棄し、戻ってきたときにも再表示しない。
  if (actionIssue && actionIssue.pathname !== pathname) {
    setActionIssue(null);
  }
  const actionError = actionIssue && actionIssue.pathname === pathname
    ? actionIssue.message : null;

  const setActionError = (message: string | null): void => {
    setActionIssue(message === null ? null : { pathname, message });
  };

  // ダイアログなどを開いた後に、古い処理のエラーが戻ることも防ぐ。
  const clearActionError = useCallback(() => {
    errorVersion.current++;
    setActionIssue(null);
  }, []);

  // 初回データを読み込み、Providerが破棄された後の状態更新を防ぐ。
  useEffect(() => {
    let active = true;

    const loadSnapshot = async (): Promise<void> => {
      try {
        const snapshot = await window.coursePlanner?.getSnapshot();
        if (!snapshot) {
          throw new Error("表示データを取得できませんでした。");
        }

        if (!active) {
          return;
        }

        setState({
          snapshot,
          isLoading: false,
          error: null,
        });
      } catch (cause) {
        if (!active) {
          return;
        }

        console.error("表示データの取得に失敗しました:", cause);

        setState({
          snapshot: null,
          isLoading: false,
          error: window.coursePlanner
            ? "データを読み込めませんでした。アプリを開き直してください。"
            : "デスクトップアプリから開いてください。"
        });
      }
    };

    void loadSnapshot();

    return () => {
      active = false;
    };
  }, []);

  // 処理中の状態管理と、操作後の再読み込み・エラー表示を共通化する。
  // 最新データを反映し、再取得できなければ古い表示を解除する。
  const updateSnapshot = (snapshot: PlannerSnapshot | null): void => {
    setState({
      snapshot,
      isLoading: false,
      error: snapshot === null
        ? "最新のデータを表示できません。アプリを開き直して状態を確認してください。"
        : null,
    });
  };

  // 保存・再取得・完了通知を分けて扱う。
  const runPlannerAction = async <Result,>(
    action: (api: CoursePlannerApi, snapshot: PlannerSnapshot) => Promise<Result>,
    onSuccess?: (
      result: Result,
      updatedSnapshot: PlannerSnapshot,
    ) => void,
  ): Promise<void> => {
    const api = window.coursePlanner;
    const snapshot = state.snapshot;
    if (!api || !snapshot || savingRef.current) return;

    savingRef.current = true;
    setIsSaving(true);
    clearActionError();
    const version = errorVersion.current;
    const showError = (message: string): void => {
      if (errorVersion.current === version) setActionError(message);
    };

    try {
      const outcome = await executePlannerAction(
        () => action(api, snapshot),
        () => api.getSnapshot(),
      );
      updateSnapshot(outcome.snapshot);
      if (outcome.status !== "saved") {
        showError(outcome.message);
        return;
      }

      // 保存後の通知エラーを、保存失敗として表示しない。
      try {
        await onSuccess?.(outcome.result, outcome.snapshot);
      } catch (cause) {
        console.error("保存後の通知に失敗しました:", cause);
        showError(
          "変更は保存されましたが、完了後の表示処理に失敗しました。\n"
          + getPlannerErrorMessage(cause, "表示内容を確認してください。"),
        );
      }
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // 取り込み・復元が失敗した場合も再取得し、呼び出し元へ理由を返す。
  const importCatalog = async (
    request: CatalogImportRequest,
  ): Promise<CatalogImportResult> => {
    const api = window.coursePlanner;
    if (!api || savingRef.current) {
      throw new Error("更新を開始できません。処理の完了を待ってください。");
    }

    savingRef.current = true;
    setIsSaving(true);
    clearActionError();
    try {
      const result = await api.importCatalog(request);
      updateSnapshot(result.snapshot);
      return result;
    } catch (cause) {
      const refreshed = await readActionSnapshot(() => api.getSnapshot());
      updateSnapshot(refreshed.snapshot);
      throw new Error([
        getPlannerErrorMessage(cause, "科目情報を更新できませんでした。"),
        refreshed.error,
      ].filter(Boolean).join("\n"), { cause });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const restoreBackup = async (): Promise<RestoreBackupResult | null> => {
    const api = window.coursePlanner;
    if (!api || savingRef.current) {
      throw new Error("復元を開始できません。処理の完了を待ってください。");
    }

    savingRef.current = true;
    setIsSaving(true);
    clearActionError();
    try {
      const result = await api.restoreBackup();
      if (result) updateSnapshot(result.snapshot);
      return result;
    } catch (cause) {
      const refreshed = await readActionSnapshot(() => api.getSnapshot());
      updateSnapshot(refreshed.snapshot);
      throw new Error([
        getPlannerErrorMessage(cause, "バックアップを復元できませんでした。"),
        refreshed.error,
      ].filter(Boolean).join("\n"), { cause });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // カゴ・履修・成績・資格の操作を、対応するAPIと共通の更新処理へつなぐ。
  const toggleBasketCourse = (courseId: string): Promise<void> =>
    runPlannerAction((api, snapshot) => {
      if (snapshot.basketCourseIds.includes(courseId)) {
        return api.removeFromBasket(courseId);
      }

      return api.addToBasket(courseId);
    });

  const submitBasket = (): Promise<void> =>
    runPlannerAction(
      (api) => api.registerBasket(),
      ({ backupWarning }) => {
        if (backupWarning) {
          window.alert(`履修登録は完了しました。\n\n${backupWarning}`);
        }
      },
    );

  const clearBasket = (): Promise<void> =>
    runPlannerAction((api) => api.clearBasket());

  const cancelEnrollment = (
    enrollmentId: number,
    onSuccess?: (grantedCourseNames: string[]) => void,
  ): Promise<void> =>
    runPlannerAction((api) => api.cancelEnrollment(enrollmentId), onSuccess);

  const saveDraftGrade = (enrollmentId: number, grade: Grade): Promise<void> =>
    runPlannerAction((api) => api.saveDraftGrade(enrollmentId, grade));

  const advanceTerm: PlannerContextValue["advanceTerm"] = (onSuccess) =>
    runPlannerAction((api) => api.advanceTerm(), onSuccess);

  const setQualificationEnabled: PlannerContextValue["setQualificationEnabled"] = (
    sourceId,
    enabled,
    onSuccess,
  ) =>
    runPlannerAction(
      async (api) => enabled
        ? api.enableQualification(sourceId)
        : api.disableQualification(sourceId),
      onSuccess,
    );

  const correctGrade = (
    enrollmentId: number,
    previousGrade: CorrectionGrade,
    correctedGrade: CorrectionGrade,
    reason: string,
    onSuccess: () => void,
  ): Promise<void> =>
    runPlannerAction(
      (api) => api.correctGrade(enrollmentId, previousGrade, correctedGrade, reason),
      onSuccess,
    );

  return (
    <PlannerContext.Provider
      value={{
        ...state, isSaving, actionError, clearActionError,
        toggleBasketCourse, submitBasket, cancelEnrollment,
        clearBasket, saveDraftGrade, advanceTerm, correctGrade,
        setQualificationEnabled, restoreBackup, importCatalog,
      }}
    >
      {children}
    </PlannerContext.Provider>
  );
};

// 各画面から共有データと操作関数を取り出し、Provider外での使用はエラーにする。
export const usePlanner = (): PlannerContextValue => {
  const context = useContext(PlannerContext);

  if (context === null) {
    throw new Error("PlannerProviderの内側でusePlannerを使用してください。");
  }

  return context;
};