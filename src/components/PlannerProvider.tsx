"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { PlannerSnapshot } from "@/types/planners";

type PlannerContextValue = {
  snapshot: PlannerSnapshot | null;
  isLoading: boolean;
  error: string | null;
};

type PlannerProviderProps = {
  children: ReactNode;
};

const PlannerContext = createContext<PlannerContextValue | null>(null);

export const PlannerProvider = ({ children }: PlannerProviderProps) => {
  const [state, setState] = useState<PlannerContextValue>({
    snapshot: null,
    isLoading: true,
    error: null,
  });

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

  return (
    <PlannerContext.Provider value={state}>
      {children}
    </PlannerContext.Provider>
  );
};

export const usePlanner = (): PlannerContextValue => {
  const context = useContext(PlannerContext);

  if (context === null) {
    throw new Error("PlannerProviderの内側でusePlannerを使用してください。");
  }

  return context;
};