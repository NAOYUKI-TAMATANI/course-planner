"use client";

import { useState } from "react";
import { usePlanner } from "./PlannerProvider";
import GraduationCelebration from "@/components/GraduationCelebration";

export default function GraduationCelebrationPreview({
  disabled = false,
}: { disabled?: boolean }) {
  // プレビューの開閉だけを管理し、履修データは変更しない。
  const { snapshot } = usePlanner();
  const [open, setOpen] = useState(false);

  return (
    <section className="grades-panel backup-button">
      <h2>卒業演出のプレビュー</h2>
      <p>文字の動き、紙吹雪、花火と、現在までの取得科目を確認できます。</p>
      <button type="button" className="backup-save-button"
        disabled={disabled} onClick={() => setOpen(true)}>
        演出を再生
      </button>

      {open && (
        <GraduationCelebration snapshot={snapshot}
          throughTermNo={snapshot?.currentTerm.termNo ?? 0}
          onClose={() => setOpen(false)} />
      )}
    </section>
  );
}