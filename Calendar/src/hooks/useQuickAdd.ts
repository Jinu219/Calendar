// ═══════════════════════════════════════════════════════════
// useQuickAdd — one sentence in, items on the calendar
// ═══════════════════════════════════════════════════════════
//
// Enter reads the sentence with the offline rule parser; ✨ / Shift+Enter asks
// Gemini (several items at once is fine). Both return whether anything was
// added, so the input keeps the sentence when it wasn't.

import { useCallback } from "react";
import { COLOR_NAMES, TODO_COLORS } from "../constants";
import type { AddMode } from "../types";
import { formatClock, formatShortDate, parseInboxEvent, parseScheduleText } from "../utils";
import type { GeminiFeatures } from "./useGemini";
import type { useTodos } from "./useTodos";

interface QuickAddOptions {
  addTodos: ReturnType<typeof useTodos>["addTodos"];
  addMode: AddMode;
  today: string;
  selectedDate: string;
  colorLabels: Record<string, string>;
  gemini: GeminiFeatures;
  showToast: (message: string) => void;
  notifyUndoable: (message: string) => void;
}

export function useQuickAdd({
  addTodos,
  addMode,
  today,
  selectedDate,
  colorLabels,
  gemini,
  showToast,
  notifyUndoable,
}: QuickAddOptions) {
  const defaultKind = addMode === "todo" ? "todo" : "schedule";

  /** Enter in quick add: the rule parser reads dates, times and repeats offline. */
  const quickAdd = useCallback((text: string): boolean => {
    const parsed = parseScheduleText(text, { today, selectedDate, defaultKind });
    const result = parseInboxEvent(parsed.event, colorLabels);

    if (!result.ok) {
      showToast(result.error);
      return false;
    }

    addTodos([result.input]);
    notifyUndoable(`"${result.input.title}" 추가 · ${parsed.understood.join(" · ") || formatShortDate(result.input.date)}`);
    return true;
  }, [defaultKind, today, selectedDate, colorLabels, addTodos, showToast, notifyUndoable]);

  /** ✨ / Shift+Enter: Gemini reads the sentence (several items at once is fine). */
  const aiQuickAdd = useCallback(async (text: string): Promise<boolean> => {
    try {
      const events = await gemini.parse(text, {
        today,
        now: formatClock(new Date()),
        selectedDate,
        defaultKind,
        categories: TODO_COLORS.map(color => colorLabels[color] || COLOR_NAMES[color]),
      });
      const results = events.map(event => parseInboxEvent(event, colorLabels));
      const inputs = results.flatMap(result => (result.ok ? [result.input] : []));

      if (inputs.length === 0) {
        const firstError = results.find(result => !result.ok);
        showToast(firstError && !firstError.ok ? firstError.error : "Gemini가 문장에서 일정을 찾지 못했어요.");
        return false;
      }

      addTodos(inputs);
      const first = inputs[0];
      const time = first.options.startTime ?? first.options.todoTime;
      notifyUndoable(
        `✨ "${first.title}"${inputs.length > 1 ? ` 외 ${inputs.length - 1}개` : ""} 추가 · ${formatShortDate(first.date)}${time ? ` ${time}` : ""}`
      );
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
      return false;
    }
  }, [gemini, today, selectedDate, defaultKind, colorLabels, addTodos, showToast, notifyUndoable]);

  return { quickAdd, aiQuickAdd };
}
