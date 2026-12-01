import { useEffect, useState } from "react";
import type { Memo, ToastMessage } from "../types";
import { closeCurrentMemoWindow } from "./useDetachedMemoWindows";
import type { ToastAction } from "./useToast";

interface MemoDeleteUndoOptions {
  memos: Memo[];
  deleteMemo: (id: string) => void;
  restoreMemo: (memo: Memo, index: number) => void;
  toast: ToastMessage | null;
  showToast: (message: string, action?: ToastAction) => void;
  /** A detached window closes once its memo is gone for good. */
  detached: boolean;
  /** Called after 실행 취소 put the memo back. */
  onRestore: (memoId: string) => void;
}

/** Delete at once, with 실행 취소 in a toast (nothing to undo for an empty memo). */
export function useMemoDeleteUndo({
  memos,
  deleteMemo,
  restoreMemo,
  toast,
  showToast,
  detached,
  onRestore,
}: MemoDeleteUndoOptions) {
  // A detached window whose memo was deleted stays open for the undo toast.
  const [closeAfterToast, setCloseAfterToast] = useState(false);

  // The undo window passed without an undo: now close the detached window.
  useEffect(() => {
    if (closeAfterToast && !toast) void closeCurrentMemoWindow();
  }, [closeAfterToast, toast]);

  return async (memo: Memo) => {
    const index = memos.findIndex(item => item.id === memo.id);
    const isEmpty = !memo.content.trim() && !memo.linkedDate;
    deleteMemo(memo.id);

    if (isEmpty) {
      if (detached) await closeCurrentMemoWindow();
      return;
    }

    if (detached) setCloseAfterToast(true);
    showToast("메모를 지웠어요", {
      label: "실행 취소",
      onAction: () => {
        restoreMemo(memo, index);
        onRestore(memo.id);
        setCloseAfterToast(false);
      },
    });
  };
}
