// ═══════════════════════════════════════════════════════════
// Detached memo windows — which memo each one shows
// ═══════════════════════════════════════════════════════════
//
// A memo dragged out of the memo window gets its own window. Each memo may
// have only one: the map (window label → memo id) lets any window find it,
// so dragging the same memo out again brings that window forward instead of
// opening a copy, and the memo window can show "따로 띄운 창에서 열려 있어요".
// Detached windows don't survive a restart, so the calendar clears the map
// when it starts.

import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { DETACHED_MEMOS_KEY } from "../constants";

export type DetachedMemoMap = Record<string, string>;

export const readDetachedMemos = (): DetachedMemoMap => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(DETACHED_MEMOS_KEY) ?? "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string")
    );
  } catch {
    return {};
  }
};

/** Record (or with null, forget) the memo shown in window `label`. */
export const setDetachedMemo = (label: string, memoId: string | null): void => {
  const map = readDetachedMemos();
  if (memoId) map[label] = memoId;
  else delete map[label];

  try {
    if (Object.keys(map).length > 0) localStorage.setItem(DETACHED_MEMOS_KEY, JSON.stringify(map));
    else localStorage.removeItem(DETACHED_MEMOS_KEY);
  } catch {
    // Storage full or blocked: worst case a memo can open twice.
  }
};

export const clearDetachedMemos = (): void => {
  try {
    localStorage.removeItem(DETACHED_MEMOS_KEY);
  } catch {
    // ignore
  }
};

/** Label of the window showing `memoId`, or null. */
export const detachedLabelFor = (map: DetachedMemoMap, memoId: string): string | null =>
  Object.keys(map).find(label => map[label] === memoId) ?? null;

// ── Acting on another memo window ───────────────────────────

const windowFor = async (memoId: string) => {
  const label = detachedLabelFor(readDetachedMemos(), memoId);
  if (!label) return null;
  const win = await WebviewWindow.getByLabel(label).catch(() => null);
  if (!win) setDetachedMemo(label, null); // closed without telling us
  return win ? { label, win } : null;
};

/** Bring forward the window showing `memoId`; false when it has none. */
export const focusDetachedMemo = async (memoId: string): Promise<boolean> => {
  const found = await windowFor(memoId);
  if (!found) return false;
  await found.win.show().catch(console.error);
  await found.win.setFocus().catch(console.error);
  return true;
};

/** Close the window showing `memoId` (the memo stays in the memo window). */
export const closeDetachedMemo = async (memoId: string): Promise<void> => {
  const found = await windowFor(memoId);
  if (!found) return;
  setDetachedMemo(found.label, null);
  await found.win.close().catch(console.error);
};
