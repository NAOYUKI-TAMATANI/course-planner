"use client";

import { useEffect, useRef, type FormEvent } from "react";
import { usePlanner } from "@/components/PlannerProvider";
import { gradeValues, type AcquiredEnrollment } from "@/types/planners";

type GradeCorrectionDialogProps = {
  target: AcquiredEnrollment;
  onClose: () => void;
};

// 成績訂正で選べる評価を、S・A・B・C・Nに限定する。
const correctionGrades = gradeValues.filter((grade) => grade !== "F");

export default function GradeCorrectionDialog({
  target,
  onClose,
}: GradeCorrectionDialogProps) {

  const dialogRef = useRef<HTMLDialogElement>(null);
  const {
    correctGrade, isSaving, actionError, clearActionError,
  } = usePlanner();

  // 開閉時に以前の操作エラーを消し、今回の訂正エラーと混ざらないようにする。
  useEffect(() => {
    clearActionError();
    const dialog = dialogRef.current;
    dialog?.showModal();

    return () => {
      dialog?.close();
      clearActionError();
    };
  }, [clearActionError]);

  // 評価の変更と訂正理由を検査し、確認で了承された場合だけ訂正を保存する。
  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();

    if (isSaving) {
      return;
    }

    const data = new FormData(event.currentTarget);
    const grade = correctionGrades.find((value) => value === data.get("grade"));
    const reason = String(data.get("reason") ?? "").trim();

    if (!grade || grade === target.grade) {
      window.alert("現在と異なる評価を選んでください。");
      return;
    }

    if (reason.length === 0 || reason.length > 500) {
      window.alert("訂正理由を1～500文字で入力してください。");
      return;
    }

    if (window.confirm(`${target.courseName}を ${target.grade} → ${grade}に訂正します。\n訂正理由 ${reason}\nよろしいですか？`)) {
      await correctGrade(target.id, target.grade, grade, reason, onClose);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="grade-correction-dialog"
      aria-labelledby="correction-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!isSaving) {
          onClose();
        }
      }}
    >
      <form onSubmit={(event) => void handleSubmit(event)}>
        <h2 id="correction-title">成績を訂正</h2>
        <p>{target.courseName} 現在の評価 {target.grade}</p>

        <label className="correction-field">
          訂正後の評価
          <select name="grade" defaultValue={target.grade} disabled={isSaving}>
            {correctionGrades.map((grade) => (
              <option key={grade} value={grade}>{grade}</option>
            ))}
          </select>
        </label>

        <label className="correction-field">
          訂正理由（必須・500文字以内）
          <textarea name="reason" required maxLength={500} rows={4} disabled={isSaving} />
        </label>

        {actionError && <p role="alert">{actionError}</p>}

        <div className="correction-buttons">
          <button type="submit" disabled={isSaving}>内容を確認</button>
          <button type="button" disabled={isSaving} onClick={onClose}>キャンセル</button>
        </div>
      </form>
    </dialog>
  )
};