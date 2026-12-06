"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { CorrectionGrade, Grade, PlannerSnapshot, QualificationDisableResult } from "@/types/planners";
import type {
  AdvanceTermResponse, CoursePlannerApi, RestoreBackupResult, CatalogImportRequest, CatalogImportResult,
} from "@/types/desktop-api";

type PlannerState = {
  snapshot: PlannerSnapshot | null;
  isLoading: boolean;
  error: string | null;
};

type PlannerContextValue = PlannerState & {
  isSaving: boolean;
  actionError: string | null;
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
  const [actionError, setActionError] = useState<string | null>(null);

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
  const runPlannerAction = async <Result,>(
    action: (api: CoursePlannerApi, snapshot: PlannerSnapshot) => Promise<Result>,
    onSuccess?: (
      result: Result,
      updatedSnapshot: PlannerSnapshot,
    ) => void,
    getErrorMessage?: (cause: unknown) => string,
  ): Promise<void> => {
    const api = window.coursePlanner;
    const snapshot = state.snapshot;

    if (!api || !snapshot || isSaving) {
      return;
    }

    setIsSaving(true);
    setActionError(null);

    try {
      const result = await action(api, snapshot);
      const upDatedSnapshot = await api.getSnapshot();

      setState({
        snapshot: upDatedSnapshot,
        isLoading: false,
        error: null,
      });

      // 操作結果と、確定後の最新データを呼出元へ渡す。
      onSuccess?.(result, upDatedSnapshot);
    } catch (cause) {
      console.error("履修データの操作に失敗しました", cause);
      setActionError(
        getErrorMessage?.(cause) ??
        "変更を反映できませんでした・画面を再読み込みして状態を確認してください。",
      );
    } finally {
      setIsSaving(false);
    }
  };

  // 取り込み・復元の結果に含まれる最新データで、画面の状態を更新する。
  const importCatalog = async (
    request: CatalogImportRequest,
  ): Promise<CatalogImportResult> => {
    const api = window.coursePlanner;
    if (!api || isSaving) {
      throw new Error("更新を開始できません。処理の完了を待ってください。");
    }

    setIsSaving(true);
    setActionError(null);

    try {
      const result = await api.importCatalog(request);
      setState({
        snapshot: result.snapshot,
        isLoading: false,
        error: null,
      });
      return result;
    } finally {
      setIsSaving(false);
    }
  };

  const restoreBackup = async (): Promise<RestoreBackupResult | null> => {
    const api = window.coursePlanner;
    if (!api || isSaving) {
      throw new Error("復元を開始できません。処理の完了を待ってください。");
    }

    setIsSaving(true);
    setActionError(null);
    try {
      const result = await api.restoreBackup();
      if (result) {
        setState({
          snapshot: result.snapshot,
          isLoading: false,
          error: null,
        });
      }
      return result;
    } finally {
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
      (cause) => {
        if (cause instanceof Error) {
          return cause.message.replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            "",
          );
        }
        return "資格認定の設定を変更できませんでした。";
      },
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
      value={{ ...state, isSaving, actionError, toggleBasketCourse, submitBasket, cancelEnrollment, clearBasket, saveDraftGrade, advanceTerm, correctGrade, setQualificationEnabled, restoreBackup, importCatalog }}>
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