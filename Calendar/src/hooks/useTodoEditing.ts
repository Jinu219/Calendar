// ═══════════════════════════════════════════════════════════
// useTodoEditing — edit, delete and move items, recurrence-aware
// ═══════════════════════════════════════════════════════════
//
// A recurring item asks first whether the change is for this date, from here
// on, or the whole series (useRecurrenceScopePrompt). Subscribed calendars are
// read-only. Every change that can be taken back shows an undo toast.

import { useCallback, useState } from "react";
import type { EventTiming, OccurrenceRef, Todo } from "../types";
import { canShiftSeries, formatShortDate, getOccurrenceTiming, timingToFields } from "../utils";
import type { useRecurrenceScopePrompt } from "./useRecurrenceScopePrompt";
import type { useTodos } from "./useTodos";

type TodoStore = ReturnType<typeof useTodos>;

export interface EditingState {
  todo: Todo;
  /** Set when only this occurrence of a recurring todo is being edited. */
  occurrenceDate: string | null;
}

interface TodoEditingOptions {
  store: Pick<TodoStore, "todos" | "updateTodo" | "editOccurrence" | "removeOccurrences" | "deleteFollowing" | "deleteTodo" | "applyTiming">;
  findTodo: (id: string) => Todo | undefined;
  withScope: ReturnType<typeof useRecurrenceScopePrompt>["withScope"];
  showToast: (message: string) => void;
  notifyUndoable: (message: string) => void;
  clearSelection: () => void;
  setSelectedDate: (date: string) => void;
}

export function useTodoEditing({
  store,
  findTodo,
  withScope,
  showToast,
  notifyUndoable,
  clearSelection,
  setSelectedDate,
}: TodoEditingOptions) {
  const { todos, updateTodo, editOccurrence, removeOccurrences, deleteFollowing, deleteTodo, applyTiming } = store;
  const [editing, setEditing] = useState<EditingState | null>(null);

  const openEditor = useCallback((todo: Todo, occurrenceDate: string | null) => {
    setEditing({
      // Editing one occurrence shows that occurrence's own dates.
      todo: occurrenceDate ? { ...todo, ...timingToFields(getOccurrenceTiming(todo, occurrenceDate)) } : todo,
      occurrenceDate,
    });
  }, []);

  const requestEdit = useCallback((todo: Todo, occurrenceDate: string) => {
    if (todo.sourceId) {
      showToast("구독 캘린더 일정은 원래 캘린더에서 수정해 주세요");
      return;
    }

    withScope(todo, occurrenceDate, "수정", choice =>
      openEditor(todo, choice === "this" ? occurrenceDate : null)
    );
  }, [withScope, openEditor, showToast]);

  const handleEventDoubleClick = useCallback((ref: OccurrenceRef) => {
    const todo = findTodo(ref.todoId);
    if (todo) requestEdit(todo, ref.occurrenceDate);
  }, [findTodo, requestEdit]);

  const requestDelete = useCallback((todo: Todo, occurrenceDate: string) => {
    withScope(todo, occurrenceDate, "삭제", choice => {
      if (choice === "this") {
        removeOccurrences([{ todoId: todo.id, occurrenceDate }]);
        notifyUndoable(`"${todo.title}" ${formatShortDate(occurrenceDate)} 일정을 삭제했어요`);
      } else if (choice === "following") {
        deleteFollowing(todo.id, occurrenceDate);
        notifyUndoable(`"${todo.title}" ${formatShortDate(occurrenceDate)}부터 이후 일정을 삭제했어요`);
      } else {
        deleteTodo(todo.id);
        notifyUndoable(`"${todo.title}"을(를) 삭제했어요`);
      }
    }, undefined, true);
  }, [withScope, removeOccurrences, deleteFollowing, deleteTodo, notifyUndoable]);

  const handleEventTimingChange = useCallback((
    ref: OccurrenceRef,
    timing: EventTiming,
    revert: () => void
  ) => {
    const todo = todos.find(t => t.id === ref.todoId);

    if (!todo) {
      revert();
      return;
    }

    // The rule can't follow this drag (평일 → 토요일, "첫째 화요일", 31일…): no 전체 choice.
    if (todo.repeat !== "none" && !canShiftSeries(todo, ref.occurrenceDate, timing)) {
      applyTiming(todo.id, ref.occurrenceDate, timing, "this");
      clearSelection();
      setSelectedDate(timing.startDate);
      notifyUndoable("반복 규칙에 맞지 않는 날이라 이 날짜만 옮겼어요");
      return;
    }

    withScope(
      todo,
      ref.occurrenceDate,
      "이동",
      choice => {
        applyTiming(todo.id, ref.occurrenceDate, timing, choice);
        clearSelection();
        setSelectedDate(timing.startDate);
      },
      revert
    );
  }, [todos, withScope, applyTiming, clearSelection, setSelectedDate, notifyUndoable]);

  const closeEditor = useCallback(() => setEditing(null), []);

  const saveEdit = useCallback((id: string, updates: Partial<Todo>) => {
    if (editing?.occurrenceDate) {
      editOccurrence(id, editing.occurrenceDate, updates);
    } else {
      updateTodo(id, updates);
    }

    setEditing(null);
  }, [editing, editOccurrence, updateTodo]);

  const deleteFromEditor = useCallback((todo: Todo) => {
    if (editing?.occurrenceDate) {
      removeOccurrences([{ todoId: todo.id, occurrenceDate: editing.occurrenceDate }]);
      notifyUndoable(`"${todo.title}" ${formatShortDate(editing.occurrenceDate)} 일정을 삭제했어요`);
    } else {
      deleteTodo(todo.id);
      notifyUndoable(`"${todo.title}"을(를) 삭제했어요`);
    }

    setEditing(null);
  }, [editing, removeOccurrences, deleteTodo, notifyUndoable]);

  return {
    editing,
    requestEdit,
    requestDelete,
    handleEventDoubleClick,
    handleEventTimingChange,
    closeEditor,
    saveEdit,
    deleteFromEditor,
  };
}
