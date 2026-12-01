// ═══════════════════════════════════════════════════════════
// useHistoryToast — undo / redo, and toasts that offer them
// ═══════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef } from "react";
import type { Todo } from "../types";
import type { ToastAction } from "./useToast";

interface HistoryToastOptions {
  todos: Todo[];
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  showToast: (message: string, action?: ToastAction) => void;
  dismissToast: () => void;
}

export function useHistoryToast({ todos, undo, redo, canUndo, canRedo, showToast, dismissToast }: HistoryToastOptions) {
  // A toast's 실행 취소 / 다시 실행 acts on the history, so it must only be
  // offered for the change it names: counting changes since the toast
  // appeared (the first is that change), any later one takes the toast away.
  const historyToastChangesRef = useRef<number | null>(null);
  useEffect(() => {
    if (historyToastChangesRef.current === null) return;
    historyToastChangesRef.current += 1;
    if (historyToastChangesRef.current > 1) {
      historyToastChangesRef.current = null;
      dismissToast();
    }
  }, [todos, dismissToast]);

  const showHistoryToast = useCallback((message: string, label: string, onAction: () => void) => {
    historyToastChangesRef.current = 0;
    showToast(message, { label, onAction });
  }, [showToast]);

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    undo();
    showHistoryToast("실행 취소했어요", "다시 실행", redo);
  }, [canUndo, undo, redo, showHistoryToast]);

  const handleRedo = useCallback(() => {
    if (!canRedo) return;
    redo();
    // A plain toast: no history action to guard, so don't let this redo count
    // as "a later change" that takes it straight away.
    historyToastChangesRef.current = null;
    showToast("다시 실행했어요");
  }, [canRedo, redo, showToast]);

  /** Toast for a change the user may want to take back right away. */
  const notifyUndoable = useCallback((message: string) => {
    showHistoryToast(message, "실행 취소", undo);
  }, [showHistoryToast, undo]);

  return { handleUndo, handleRedo, notifyUndoable };
}
