// ═══════════════════════════════════════════════════════════
// useNotionAutoExport — "내보내기" button and the automatic export
// ═══════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from "react";
import type { Todo } from "../types";
import type { NotionExportResult, NotionFeatures } from "./useNotion";

/** Automatic Notion export waits for edits to settle. */
const NOTION_AUTO_SYNC_DELAY_MS = 20_000;

const describeExport = (result: NotionExportResult) =>
  `Notion 내보내기: 새로 ${result.created} · 갱신 ${result.updated} · 그대로 ${result.skipped}` +
  (result.failed ? ` · 실패 ${result.failed} (${result.firstError ?? "알 수 없는 오류"})` : "");

export function useNotionAutoExport(
  todos: Todo[],
  notion: NotionFeatures,
  autoSync: boolean,
  showToast: (message: string) => void
) {
  const exportRef = useRef(notion.exportTodos);
  exportRef.current = notion.exportTodos;
  // Bumped to re-arm the automatic export when it found one still running.
  const [retry, setRetry] = useState(0);

  /** Runs an export and returns the summary to show. */
  const exportNow = useCallback(async (): Promise<string> => {
    const result = await exportRef.current(todos);
    return result ? describeExport(result) : "이미 내보내는 중이에요.";
  }, [todos]);

  // Automatic export: a while after the last edit, send whatever changed.
  useEffect(() => {
    if (!autoSync || !notion.ready) return;

    const timer = window.setTimeout(async () => {
      try {
        const result = await exportRef.current(todos);
        // An export was still running (a big first sync): try again after the
        // usual delay, so edits made meanwhile still get sent.
        if (result === null) setRetry(n => n + 1);
        else if (result.failed) showToast(describeExport(result));
      } catch (error) {
        showToast(`Notion 자동 내보내기 실패: ${error instanceof Error ? error.message : String(error)}`);
      }
    }, NOTION_AUTO_SYNC_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [todos, autoSync, notion.ready, showToast, retry]);

  return exportNow;
}
