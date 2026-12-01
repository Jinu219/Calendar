// ═══════════════════════════════════════════════════════════
// useSelectionActions — what the keyboard does to selected items
// ═══════════════════════════════════════════════════════════
//
// Space toggles done, Enter edits, Delete removes, Ctrl+C / Ctrl+V copy the
// selected occurrences onto the selected day.

import { useCallback, useRef } from "react";
import type { OccurrenceRef, Todo } from "../types";
import { formatShortDate, getTodoSpanDays, shiftDate } from "../utils";
import type { useTodos } from "./useTodos";

type TodoStore = ReturnType<typeof useTodos>;

interface SelectionActionsOptions {
  store: Pick<TodoStore, "todos" | "toggleDoneMany" | "removeOccurrences" | "addTodos">;
  selection: OccurrenceRef[];
  clearSelection: () => void;
  selectedDate: string;
  findTodo: (id: string) => Todo | undefined;
  requestEdit: (todo: Todo, occurrenceDate: string) => void;
  showToast: (message: string) => void;
  notifyUndoable: (message: string) => void;
}

export function useSelectionActions({
  store,
  selection,
  clearSelection,
  selectedDate,
  findTodo,
  requestEdit,
  showToast,
  notifyUndoable,
}: SelectionActionsOptions) {
  const { todos, toggleDoneMany, removeOccurrences, addTodos } = store;
  const copiedRefs = useRef<OccurrenceRef[]>([]);

  const toggleSelected = useCallback(() => {
    toggleDoneMany(selection);
  }, [selection, toggleDoneMany]);

  const editSelected = useCallback(() => {
    const ref = selection[0];
    const todo = ref && findTodo(ref.todoId);
    if (todo) requestEdit(todo, ref.occurrenceDate);
  }, [selection, findTodo, requestEdit]);

  const deleteSelected = useCallback(() => {
    if (selection.length === 0) return;

    removeOccurrences(selection);
    notifyUndoable(`${selection.length}개 항목을 삭제했어요`);
    clearSelection();
  }, [selection, removeOccurrences, notifyUndoable, clearSelection]);

  const copySelected = useCallback(() => {
    copiedRefs.current = selection;
    showToast(`${selection.length}개 항목을 복사했어요 · 날짜를 고르고 Ctrl+V`);
  }, [selection, showToast]);

  // A pasted item is a one-off copy of that occurrence on the selected day.
  const paste = useCallback(() => {
    const inputs = copiedRefs.current.flatMap(ref => {
      const original = todos.find(t => t.id === ref.todoId);
      if (!original) return [];

      return [{
        title: original.title,
        date: selectedDate,
        options: {
          color: original.color,
          allDay: original.allDay,
          todoTime: original.todoTime,
          startTime: original.startTime,
          endTime: original.endTime,
          kind: original.kind,
          reminderMinutes: original.reminderMinutes,
          subtasks: original.subtasks?.map(s => ({ ...s, done: false })),
          startDate: selectedDate,
          endDate: shiftDate(selectedDate, getTodoSpanDays(original)),
        },
      }];
    });

    if (inputs.length === 0) return;

    addTodos(inputs);
    notifyUndoable(`${inputs.length}개 항목을 ${formatShortDate(selectedDate)}에 붙여넣었어요`);
  }, [todos, selectedDate, addTodos, notifyUndoable]);

  return { toggleSelected, editSelected, deleteSelected, copySelected, paste };
}
