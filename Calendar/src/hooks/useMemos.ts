import { useCallback } from "react";
import type { Memo } from "../types";
import { DEFAULT_MEMO_COLOR, MEMOS_KEY } from "../constants";
import { createId } from "../utils";
import { useSharedJsonState } from "./useSharedStorage";

const nowIso = () => new Date().toISOString();

const createMemo = (): Memo => ({
  id: createId("memo"),
  content: "",
  color: DEFAULT_MEMO_COLOR,
  createdAt: nowIso(),
  updatedAt: nowIso(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export const normalizeMemos = (value: unknown): Memo[] => {
  if (!Array.isArray(value)) {
    return [createMemo()];
  }

  const memos = value.filter(isRecord).map(memo => {
    const createdAt = typeof memo.createdAt === "string"
      ? memo.createdAt
      : nowIso();

    return {
      id: typeof memo.id === "string" ? memo.id : createId("memo"),
      content: typeof memo.content === "string" ? memo.content : "",
      color: typeof memo.color === "string" ? memo.color : DEFAULT_MEMO_COLOR,
      createdAt,
      updatedAt: typeof memo.updatedAt === "string" ? memo.updatedAt : createdAt,
      linkedDate: typeof memo.linkedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(memo.linkedDate)
        ? memo.linkedDate
        : undefined,
    };
  });

  return memos.length > 0 ? memos : [createMemo()];
};

const loadMemos = (): Memo[] => {
  try {
    const raw = localStorage.getItem(MEMOS_KEY);

    if (!raw) {
      return [createMemo()];
    }

    return normalizeMemos(JSON.parse(raw));
  } catch {
    return [createMemo()];
  }
};

export function useMemos() {
  // Shared with the memo window and every detached memo window: this window
  // saves only its own edits and takes the others’ without saving them back.
  const [memos, setMemos] = useSharedJsonState<Memo[]>(MEMOS_KEY, loadMemos, raw =>
    raw ? normalizeMemos(JSON.parse(raw)) : [createMemo()]
  );

  const addMemo = useCallback(() => {
    const memo = createMemo();

    setMemos(prev => [...prev, memo]);

    return memo.id;
  }, []);

  const updateMemo = useCallback(
    (id: string, patch: Partial<Pick<Memo, "content" | "color" | "linkedDate">>) => {
      setMemos(prev =>
        prev.map(memo =>
          memo.id === id
            ? {
                ...memo,
                ...patch,
                updatedAt: nowIso(),
              }
            : memo
        )
      );
    },
    []
  );

  const deleteMemo = useCallback((id: string) => {
    setMemos(prev => {
      const next = prev.filter(memo => memo.id !== id);

      return next.length > 0 ? next : [createMemo()];
    });
  }, []);

  /** Put a deleted memo back where it was (the undo of deleteMemo). */
  const restoreMemo = useCallback((memo: Memo, index: number) => {
    setMemos(prev => {
      if (prev.some(item => item.id === memo.id)) return prev;
      // Deleting the last memo left an empty one in its place; drop it again.
      const base = prev.length === 1 && !prev[0].content.trim() && !prev[0].linkedDate ? [] : prev;
      const next = [...base];
      next.splice(Math.min(Math.max(index, 0), next.length), 0, memo);
      return next;
    });
  }, []);

  const moveMemo = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) return;

    setMemos(prev => {
      const fromIndex = prev.findIndex(memo => memo.id === fromId);
      const toIndex = prev.findIndex(memo => memo.id === toId);

      if (fromIndex < 0 || toIndex < 0) {
        return prev;
      }

      const next = [...prev];
      const [movedMemo] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, movedMemo);

      return next;
    });
  }, []);

  return {
    memos,
    addMemo,
    updateMemo,
    deleteMemo,
    restoreMemo,
    moveMemo,
  };
}
