"use client";

import { useEffect, useRef, useState } from "react";
import type { PlannerSnapshot } from "@/types/planners";
import GraduationParticles from "@/components/GraduationParticles";
import GraduationCourseHistory from "@/components/GraduationCourseHistory";

type Props = {
  snapshot: PlannerSnapshot | null;
  throughTermNo?: number;
  onClose: () => void;
};

export default function GraduationCelebration({
  snapshot, throughTermNo, onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const historyTitleRef = useRef<HTMLHeadingElement>(null);
  const replayButtonRef = useRef<HTMLButtonElement>(null);
  const [replay, setReplay] = useState(0);
  const [showCourses, setShowCourses] = useState(false);

  // 本番では最後に確定したQまで、プレビューでは指定されたQまで表示する。
  const endTermNo = throughTermNo ?? (snapshot
    ? snapshot.currentTerm.termNo - (snapshot.currentTerm.closedAt === null ? 1 : 0)
    : 0);

  useEffect(() => {
    // モーダル表示中の背景操作とスクロールを止める。
    const dialog = dialogRef.current;
    const previousOverflow = document.documentElement.style.overflow;
    dialog?.showModal();
    document.documentElement.style.overflow = "hidden";

    return () => {
      dialog?.close();
      document.documentElement.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    // 画面切替後もキーボード操作を続けられるよう、フォーカスを移す。
    if (showCourses) historyTitleRef.current?.focus();
    else replayButtonRef.current?.focus();
  }, [showCourses]);

  const replayCelebration = () => {
    setShowCourses(false);
    setReplay((value) => value + 1);
  };

  return (
    <dialog ref={dialogRef} className="graduation-dialog"
      aria-labelledby={showCourses ? "graduation-history-title" : "graduation-title"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}>
      {showCourses ? (
        <section className="graduation-history">
          <header className="graduation-history-heading">
            <h2 id="graduation-history-title"
              ref={historyTitleRef} tabIndex={-1}>
              学んだ科目
            </h2>
            <button type="button" className="backup-save-button"
              onClick={replayCelebration}>
              お祝い画面へ戻る
            </button>
          </header>

          {snapshot && (
            <GraduationCourseHistory
              enrollments={snapshot.acquiredEnrollments}
              throughTermNo={endTermNo} />
          )}
        </section>
      ) : (
        // 一覧への切替でCanvasを外し、紙吹雪と花火の描画も止める。
        <div className="graduation-scene" key={replay}>
          <GraduationParticles />
          <div className="graduation-message">
            <p>Congratulation!!</p>
            <h2 id="graduation-title">卒業おめでとう！！</h2>
            <button type="button" className="graduation-view-courses"
              disabled={!snapshot} onClick={() => setShowCourses(true)}>
              学んだ科目を見る
            </button>
          </div>
        </div>

      )}

      <div className="graduation-controls">
        <button type="button" ref={replayButtonRef}
          onClick={replayCelebration}>
          もう一度再生
        </button>
        <button type="button" onClick={onClose}>閉じる</button>
      </div>
    </dialog >
  );
}