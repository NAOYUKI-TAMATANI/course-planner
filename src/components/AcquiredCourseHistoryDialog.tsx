"use client";

import { useEffect, useRef } from "react";
import type { PlannerSnapshot } from "@/types/planners";
import GraduationCourseHistory from "@/components/GraduationCourseHistory";
import { getLastConfirmedTermNo } from "@/lib/graduation-celebration";

type Props = {
  snapshot: PlannerSnapshot;
  onClose: () => void;
};

export default function AcquiredCourseHistoryDialog({
  snapshot, onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // 一覧を開き、背景のスクロールを止めて見出しへ移動する。
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.documentElement.style.overflow;

    dialog?.showModal();
    document.documentElement.style.overflow = "hidden";
    titleRef.current?.focus();

    return () => {
      // 閉じたら、元のスクロール設定と操作位置へ戻す。
      dialog?.close();
      document.documentElement.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="acquired-history-dialog"
      aria-labelledby="acquired-history-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="graduation-history-heading">
        <h2 id="acquired-history-title" ref={titleRef} tabIndex={-1}>学んだ科目</h2>
        <button type="button" className="backup-save-button" onClick={onClose}>
          閉じる
        </button>
      </header>

      {/* 最新の取得済みデータで、確定した学期までの一覧を表示する。 */}
      <div className="acquired-history-content">
        <GraduationCourseHistory
          enrollments={snapshot.acquiredEnrollments}
          throughTermNo={getLastConfirmedTermNo(snapshot)}
        />
      </div>
    </dialog>
  );
}