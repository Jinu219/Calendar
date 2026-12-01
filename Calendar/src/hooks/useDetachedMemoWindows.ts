// ═══════════════════════════════════════════════════════════
// useDetachedMemoWindows — memos dragged out into windows of their own
// ═══════════════════════════════════════════════════════════
//
// One window per memo: `cwa:detached-memos` (window label → memo id, see
// utils/detachedMemos.ts) tells every window which memo is open where. Only
// the memo window tracks the map; a detached window shows just its own memo.

import { useCallback, useState } from "react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { DETACHED_MEMOS_KEY } from "../constants";
import { useStorageListener } from "./useSharedStorage";
import {
  closeDetachedMemo,
  detachedLabelFor,
  fitOnScreen,
  focusDetachedMemo,
  readDetachedMemos,
  screenPointOf,
  setDetachedMemo,
  type DetachedMemoMap,
} from "../utils";

const DETACHED_LABELS = [
  "memo-detached-1",
  "memo-detached-2",
  "memo-detached-3",
  "memo-detached-4",
  "memo-detached-5",
] as const;

const DETACHED_MEMO_WIDTH = 300;
const DETACHED_MEMO_HEIGHT = 320;

const getAvailableDetachedLabel = async () => {
  for (const label of DETACHED_LABELS) {
    if (!await WebviewWindow.getByLabel(label)) {
      return label;
    }
  }

  return null;
};

/** Close the window this board is in. */
export const closeCurrentMemoWindow = async () => {
  try {
    const current = getCurrentWindow();
    // A detached window takes its memo off the map as it goes.
    setDetachedMemo(current.label, null);
    await current.close();
  } catch (error) {
    console.error("Failed to close memo window:", error);
  }
};

export function useDetachedMemoWindows(detached: boolean, showToast: (message: string) => void) {
  // Which memos are open in their own window (only the memo window shows this).
  const [detachedMap, setDetachedMap] = useState<DetachedMemoMap>(() => (detached ? {} : readDetachedMemos()));
  useStorageListener(DETACHED_MEMOS_KEY, () => {
    if (!detached) setDetachedMap(readDetachedMemos());
  });

  // This window's own writes to the map fire no storage event here, so re-read after them.
  const refreshDetachedMap = useCallback(() => setDetachedMap(readDetachedMemos()), []);

  /** True when `memoId` has its own window (the memo window then doesn't edit it). */
  const isOpenElsewhere = useCallback(
    (memoId: string) => !detached && detachedLabelFor(detachedMap, memoId) !== null,
    [detached, detachedMap]
  );

  const createDetachedMemoWindow = useCallback(async (
    targetMemoId: string,
    screenX: number,
    screenY: number
  ) => {
    // One window per memo: dragging it out again brings that window forward.
    if (await focusDetachedMemo(targetMemoId)) return;

    const label = await getAvailableDetachedLabel();

    if (!label) {
      showToast("메모창은 5개까지 열 수 있어요. 하나를 닫고 다시 해 주세요.");
      return;
    }

    const point = screenPointOf({ screenX, screenY });
    const scale = window.devicePixelRatio;
    const position = await fitOnScreen(
      point.x - (DETACHED_MEMO_WIDTH / 2) * scale,
      point.y - 36 * scale,
      DETACHED_MEMO_WIDTH,
      DETACHED_MEMO_HEIGHT
    );

    // Created hidden and placed in physical pixels so it lands right on any monitor.
    const detachedWindow = new WebviewWindow(label, {
      url: `/?window=memo&detached=true&memoId=${encodeURIComponent(targetMemoId)}`,
      title: "Calendar Memo",
      width: DETACHED_MEMO_WIDTH,
      height: DETACHED_MEMO_HEIGHT,
      decorations: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: false,
      visible: false,
      shadow: false,
    });

    setDetachedMemo(label, targetMemoId);
    refreshDetachedMap();

    detachedWindow.once("tauri://created", async () => {
      await detachedWindow.setPosition(position).catch(console.error);
      await detachedWindow.show().catch(console.error);
    });

    detachedWindow.once("tauri://error", error => {
      console.error("Failed to create detached memo window:", error);
      setDetachedMemo(label, null);
      refreshDetachedMap();
      showToast(`메모창을 만들지 못했어요: ${String(error)}`);
    });
  }, [refreshDetachedMap, showToast]);

  /** Bring the memo's window forward; if it was closed without telling us, forget it. */
  const showDetachedMemo = useCallback((targetMemoId: string) => {
    void focusDetachedMemo(targetMemoId).then(found => {
      if (!found) refreshDetachedMap();
    });
  }, [refreshDetachedMap]);

  /** Close the memo's own window and go on editing it here. */
  const mergeDetachedMemo = useCallback(async (targetMemoId: string) => {
    await closeDetachedMemo(targetMemoId);
    refreshDetachedMap();
  }, [refreshDetachedMap]);

  return { isOpenElsewhere, createDetachedMemoWindow, showDetachedMemo, mergeDetachedMemo };
}
