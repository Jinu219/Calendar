// ═══════════════════════════════════════════════════════════
// CalendarPage Component
// ═══════════════════════════════════════════════════════════
//
// The main window: puts the calendar, the todo panel, the settings and the
// dialogs together. The behaviour lives in hooks — navigation
// (useCalendarNavigation), editing (useTodoEditing), keyboard actions on the
// selection (useSelectionActions), quick add (useQuickAdd), undo toasts
// (useHistoryToast), Notion (useNotionAutoExport), backups and updates
// (useDataControls) — so this file mostly wires them to the components.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

import {
  useTodos,
  useSettings,
  useHolidays,
  useSystemFonts,
  useLunarDate,
  useWindowBehavior,
  useWindowPosition,
  useCalendarModal,
  useTodoPanelResize,
  useCalendarKeyboardShortcuts,
  usePreventBrowserBehaviors,
  useMemoWindow,
  useMemos,
  useReminders,
  useToday,
  useToast,
  useCalendarFeeds,
  useTrayStatus,
  useSelection,
  useRecurrenceScopePrompt,
  useAssistantInbox,
  useNotion,
  useGemini,
  useCalendarNavigation,
  useHistoryToast,
  useTodoEditing,
  useSelectionActions,
  useQuickAdd,
  useNotionAutoExport,
  useDataControls,
} from "../hooks";

import {
  TitleBar,
  CalendarView,
  TimelineView,
  TodoPanel,
  SettingsDrawer,
  AddEventModal,
  EditTodoModal,
  RecurrenceScopeModal,
  ShortcutHelpModal,
  SearchModal,
  StatsModal,
  Toast,
} from "../components";

import { FLASH_MESSAGE_KEY, MEMO_FOCUS_KEY } from "../constants";
import {
  clearDetachedMemos,
  expandTodos,
  focusDetachedMemo,
  formatShortDate,
  getHolidayEvents,
  getOccurrenceStartOn,
  getOverdueTodos,
  parseLocalDate,
} from "../utils";
import type { AddMode, OccurrenceRef, Todo } from "../types";

/**
 * FullCalendar swallows mousedown (for dragging), so clicking the calendar never
 * blurs a focused text field and the keyboard shortcuts would keep typing into it.
 */
const releaseTextFocus = () => {
  const active = document.activeElement as HTMLElement | null;
  if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) active.blur();
};

export const CalendarPage: React.FC = () => {
  // ───────────────────────────────────────────────────────
  // Data and settings
  // ───────────────────────────────────────────────────────

  const today = useToday();
  const [addMode, setAddMode] = useState<AddMode>("schedule");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [globalShortcut, setGlobalShortcut] = useState<string | null>(null);
  const quickAddRef = useRef<HTMLInputElement>(null);

  const todoStore = useTodos();
  const { todos, addTodo, addTodos, toggleDone, toggleSubtask, moveTodo, carryOverTodos } = todoStore;
  const { settings, setSetting, toggleAutostart, resetSettings } = useSettings();
  const { toast, showToast, dismissToast } = useToast();
  const { memos } = useMemos();
  const { feedTodos, statusFor: feedStatusFor, refresh: refreshFeeds } = useCalendarFeeds(settings.calendarFeeds);
  const { selection, select, setSelection, clearSelection } = useSelection(todos);
  const scope = useRecurrenceScopePrompt();
  const notion = useNotion(settings);
  const gemini = useGemini(settings);
  const { filteredFonts, fontSearch, setFontSearch } = useSystemFonts();

  const nav = useCalendarNavigation(today, settings.timelineSpan);
  const { view, selectedDate, setSelectedDate, timelineRange, visibleDates, goToDate } = nav;

  // Holidays for every year on screen (calendar and timeline).
  const holidayYears = useMemo(() => [
    parseLocalDate(today).getFullYear(),
    visibleDates.start.getFullYear(),
    visibleDates.end.getFullYear(),
    parseLocalDate(timelineRange.start).getFullYear(),
    parseLocalDate(timelineRange.end).getFullYear(),
  ], [today, visibleDates, timelineRange]);

  const { holidays } = useHolidays(holidayYears);

  // ───────────────────────────────────────────────────────
  // Derived state
  // ───────────────────────────────────────────────────────

  const editMode = settings.editMode;

  // Own items plus subscribed calendars, filtered by the schedule/todo/all toggle
  // and the category filter. Mutation hooks always work on the full own list.
  const visibleTodos = useMemo(() => {
    const hidden = new Set(settings.hiddenColors);

    return [...todos, ...feedTodos].filter(t =>
      !hidden.has(t.color) && (addMode === "all" || (t.kind ?? "schedule") === addMode)
    );
  }, [todos, feedTodos, addMode, settings.hiddenColors]);

  // Day cells show holiday names in the month view; the week view needs them as events.
  const calendarEvents = useMemo(
    () => [
      ...expandTodos(visibleTodos, visibleDates.start, visibleDates.end),
      ...(view === "timeGridWeek" ? getHolidayEvents(holidays, visibleDates.start, visibleDates.end) : []),
    ],
    [visibleTodos, visibleDates, holidays, view]
  );

  const memoDates = useMemo(
    () => new Set(memos.flatMap(memo => (memo.linkedDate ? [memo.linkedDate] : []))),
    [memos]
  );
  const linkedMemos = useMemo(
    () => memos.filter(memo => memo.linkedDate === selectedDate),
    [memos, selectedDate]
  );
  const overdue = useMemo(
    () => (addMode === "schedule" ? [] : getOverdueTodos(todos, today)),
    [todos, today, addMode]
  );

  const findTodo = useCallback(
    (id: string) => todos.find(t => t.id === id) ?? feedTodos.find(t => t.id === id),
    [todos, feedTodos]
  );

  // One-shot message left by a reload (e.g. after importing a backup).
  useEffect(() => {
    const message = sessionStorage.getItem(FLASH_MESSAGE_KEY);
    if (!message) return;

    sessionStorage.removeItem(FLASH_MESSAGE_KEY);
    showToast(message);
  }, [showToast]);

  // Detached memo windows don't survive a restart; forget any left on the map.
  useEffect(() => {
    clearDetachedMemos();
  }, []);

  useEffect(() => {
    invoke<string | null>("get_global_shortcut")
      .then(shortcut => setGlobalShortcut(shortcut ?? null))
      .catch(() => setGlobalShortcut(null));
  }, []);

  // ───────────────────────────────────────────────────────
  // Feature hooks
  // ───────────────────────────────────────────────────────

  const lunarDate = useLunarDate(selectedDate, settings.useLunar);

  useWindowBehavior({
    windowLevel: settings.windowLevel,
    showOnTaskbar: settings.showOnTaskbar,
  });

  useWindowPosition();
  useReminders(todos, settings);
  useTrayStatus(todos, today);
  usePreventBrowserBehaviors();

  const { memoOpen, toggleMemoWindow, openMemoWindow } = useMemoWindow();
  const { backup, update } = useDataControls({
    autoBackup: settings.autoBackup,
    autoUpdateCheck: settings.autoUpdateCheck,
    today,
    showToast,
  });

  const { modal, closeModal, openAddTodoModal, handleSelect, handleAddEventSubmit } = useCalendarModal({
    addTodo,
    setSelectedDate,
    addMode,
  });

  const { isResizing, startResize } = useTodoPanelResize({
    editMode,
    todoPanelWidth: settings.todoPanelWidth,
    setTodoPanelWidth: width => setSetting("todoPanelWidth", width),
  });

  const { handleUndo, handleRedo, notifyUndoable } = useHistoryToast({
    todos,
    undo: todoStore.undo,
    redo: todoStore.redo,
    canUndo: todoStore.canUndo,
    canRedo: todoStore.canRedo,
    showToast,
    dismissToast,
  });

  const editing = useTodoEditing({
    store: todoStore,
    findTodo,
    withScope: scope.withScope,
    showToast,
    notifyUndoable,
    clearSelection,
    setSelectedDate,
  });
  const { requestEdit, requestDelete } = editing;

  const selectionActions = useSelectionActions({
    store: todoStore,
    selection,
    clearSelection,
    selectedDate,
    findTodo,
    requestEdit,
    showToast,
    notifyUndoable,
  });

  const { quickAdd, aiQuickAdd } = useQuickAdd({
    addTodos,
    addMode,
    today,
    selectedDate,
    colorLabels: settings.colorLabels,
    gemini,
    showToast,
    notifyUndoable,
  });

  const exportToNotion = useNotionAutoExport(todos, notion, settings.notionAutoSync, showToast);

  // Items Claude adds from a conversation (Calendar MCP server → inbox files).
  const { lastInbox } = useAssistantInbox(settings.assistantInbox, settings.colorLabels, useCallback(inputs => {
    addTodos(inputs);
    const first = inputs[0];
    notifyUndoable(
      `Claude가 "${first.title}"${inputs.length > 1 ? ` 외 ${inputs.length - 1}개를` : "을(를)"} 추가했어요 · ${formatShortDate(first.date)}`
    );
  }, [addTodos, notifyUndoable]));

  // ───────────────────────────────────────────────────────
  // Handlers
  // ───────────────────────────────────────────────────────

  const toggleSettingsDrawer = useCallback(() => setSettingsOpen(prev => !prev), []);
  const closeSettingsDrawer = useCallback(() => setSettingsOpen(false), []);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const openStats = useCallback(() => setStatsOpen(true), []);

  const toggleEditMode = useCallback(() => {
    setSetting("editMode", !editMode);
  }, [editMode, setSetting]);

  const handleHiddenColorsChange = useCallback(
    (hiddenColors: string[]) => setSetting("hiddenColors", hiddenColors),
    [setSetting]
  );

  const handleEventClick = useCallback((ref: OccurrenceRef, additive: boolean) => {
    releaseTextFocus();
    setSelectedDate(ref.occurrenceDate);

    // Subscribed items can't be completed, edited or deleted, so they aren't selectable.
    if (findTodo(ref.todoId)?.sourceId) return;
    select(ref, additive);
  }, [findTodo, select, setSelectedDate]);

  const handleDateClick = useCallback((dateStr: string) => {
    setSelectedDate(dateStr);
    clearSelection();

    // In todo mode a click on a day leads straight into typing a task for it.
    if (addMode === "todo") quickAddRef.current?.focus();
    else releaseTextFocus();
  }, [addMode, clearSelection, setSelectedDate]);

  const handleEscape = useCallback(() => {
    if (settingsOpen) {
      setSettingsOpen(false);
    } else {
      clearSelection();
    }
  }, [settingsOpen, clearSelection]);

  const handleOpenAddTodoModal = useCallback(() => {
    openAddTodoModal(selectedDate);
  }, [openAddTodoModal, selectedDate]);

  const handleCarryOver = useCallback((ids: string[]) => {
    carryOverTodos(ids, today);
    notifyUndoable(`지난 할 일 ${ids.length}개를 오늘로 옮겼어요`);
  }, [carryOverTodos, today, notifyUndoable]);

  const handleOpenMemo = useCallback(async (memoId: string) => {
    // A memo in its own window: bring that window forward.
    if (await focusDetachedMemo(memoId)) return;
    // The memo window listens for this key and switches to that memo.
    localStorage.setItem(MEMO_FOCUS_KEY, `${memoId}|${Date.now()}`);
    openMemoWindow();
  }, [openMemoWindow]);

  const handleSearchPick = useCallback((todo: Todo, date: string) => {
    setSearchOpen(false);
    goToDate(date);

    const occurrenceDate = getOccurrenceStartOn(todo, date) ?? date;
    if (!todo.sourceId) setSelection([{ todoId: todo.id, occurrenceDate }]);
  }, [goToDate, setSelection]);

  const handleSearchPickMemo = useCallback((memoId: string) => {
    setSearchOpen(false);
    handleOpenMemo(memoId);
  }, [handleOpenMemo]);

  useCalendarKeyboardShortcuts({
    hasSelection: selection.length > 0,
    onPrevious: nav.handlePrevious,
    onNext: nav.handleNext,
    onToday: nav.handleToday,
    onViewChange: nav.handleViewChange,
    onNewItem: handleOpenAddTodoModal,
    onFocusQuickAdd: () => quickAddRef.current?.focus(),
    onToggleSelected: selectionActions.toggleSelected,
    onEditSelected: selectionActions.editSelected,
    onDeleteSelected: selectionActions.deleteSelected,
    onCopy: selectionActions.copySelected,
    onPaste: selectionActions.paste,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onEscape: handleEscape,
    onShowHelp: openHelp,
    onOpenSearch: openSearch,
    onOpenStats: openStats,
  });

  const handleResizeKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;

    e.preventDefault();
    e.stopPropagation();
    const delta = e.key === "ArrowLeft" ? 10 : -10;
    setSetting("todoPanelWidth", Math.min(480, Math.max(200, settings.todoPanelWidth + delta)));
  };

  // ───────────────────────────────────────────────────────
  // Render
  // ───────────────────────────────────────────────────────

  return (
    <div
      className={`app-root today-${settings.todayStyle}`}
      style={{ cursor: isResizing ? "ew-resize" : undefined }}
    >
      <TitleBar
        view={view}
        navUnit={nav.navUnit}
        onViewChange={nav.handleViewChange}
        viewTitle={nav.viewTitle}
        viewMonth={nav.viewMonth}
        onJumpToMonth={nav.handleJumpToMonth}
        today={today}
        onPrevious={nav.handlePrevious}
        onNext={nav.handleNext}
        onToday={nav.handleToday}
        settingsOpen={settingsOpen}
        onSettingsToggle={toggleSettingsDrawer}
        editMode={editMode}
        onEditModeToggle={toggleEditMode}
        onOpenSearch={openSearch}
        colorLabels={settings.colorLabels}
        hiddenColors={settings.hiddenColors}
        onHiddenColorsChange={handleHiddenColorsChange}
        addMode={addMode}
        onAddModeChange={setAddMode}
      />

      <main className="glass-panel main-panel">
        <div
          className="app-body"
          style={{ userSelect: isResizing ? "none" : undefined }}
        >
          {view === "timeline" ? (
            <TimelineView
              todos={visibleTodos}
              anchorDate={nav.timelineAnchor}
              span={settings.timelineSpan}
              onSpanChange={span => {
                setSetting("timelineSpan", span);
                nav.recentreTimeline();
              }}
              selectedDate={selectedDate}
              today={today}
              holidays={holidays}
              use24Hour={settings.use24Hour}
              onSelectDate={setSelectedDate}
              onOpenItem={(todo, occurrenceDate) => {
                setSelectedDate(occurrenceDate);
                requestEdit(todo, occurrenceDate);
              }}
            />
          ) : (
            <CalendarView
              view={view}
              events={calendarEvents}
              holidays={holidays}
              settings={settings}
              selectedDate={selectedDate}
              selection={selection}
              memoDates={memoDates}
              onDateClick={handleDateClick}
              onSelect={handleSelect}
              onEventClick={handleEventClick}
              onEventDoubleClick={editing.handleEventDoubleClick}
              onEventTimingChange={editing.handleEventTimingChange}
              onCalendarApiReady={nav.setCalendarApi}
              onDatesChange={nav.handleDatesChange}
              editMode={editMode}
              calendarMode={addMode}
            />
          )}

          <div
            className={`resize-handle ${editMode ? "visible" : ""} ${
              isResizing ? "active" : ""
            }`}
            role="separator"
            aria-orientation="vertical"
            aria-label="할 일 패널 너비 조절"
            aria-valuenow={settings.todoPanelWidth}
            aria-valuemin={200}
            aria-valuemax={480}
            tabIndex={editMode ? 0 : -1}
            onMouseDown={startResize}
            onKeyDown={editMode ? handleResizeKeyDown : undefined}
            title={editMode ? "드래그하거나 ←/→ 키로 할 일 패널 크기 조절" : undefined}
          />

          <TodoPanel
            selectedDate={selectedDate}
            today={today}
            todos={visibleTodos}
            settings={settings}
            addMode={addMode}
            holidayName={holidays[selectedDate]}
            lunarDate={lunarDate}
            selection={selection}
            overdue={overdue}
            linkedMemos={linkedMemos}
            quickAddRef={quickAddRef}
            onQuickAdd={quickAdd}
            aiReady={gemini.ready}
            onAiQuickAdd={aiQuickAdd}
            onOpenAddModal={handleOpenAddTodoModal}
            memoOpen={memoOpen}
            onToggleMemo={toggleMemoWindow}
            onOpenMemo={handleOpenMemo}
            onOpenStats={openStats}
            onToggleDone={ref => toggleDone(ref.todoId, ref.occurrenceDate)}
            onToggleSubtask={toggleSubtask}
            onCarryOver={handleCarryOver}
            onRequestEdit={requestEdit}
            onRequestDelete={requestDelete}
            onMoveTodo={moveTodo}
          />
        </div>
      </main>

      <SettingsDrawer
        isOpen={settingsOpen}
        settings={settings}
        onClose={closeSettingsDrawer}
        onSetSetting={setSetting}
        onToggleAutostart={toggleAutostart}
        onResetSettings={resetSettings}
        filteredFonts={filteredFonts}
        fontSearch={fontSearch}
        onFontSearchChange={setFontSearch}
        backup={backup}
        update={update}
        feedStatusFor={feedStatusFor}
        onRefreshFeeds={refreshFeeds}
        globalShortcut={globalShortcut}
        onShowHelp={openHelp}
        notion={notion}
        onNotionExport={exportToNotion}
        lastInbox={lastInbox}
        gemini={gemini}
      />

      <AddEventModal
        isOpen={modal.open}
        initialData={modal}
        defaultReminderMinutes={settings.reminderMinutesBefore}
        colorLabels={settings.colorLabels}
        onClose={closeModal}
        onSubmit={handleAddEventSubmit}
      />

      <EditTodoModal
        todo={editing.editing?.todo ?? null}
        defaultReminderMinutes={settings.reminderMinutesBefore}
        colorLabels={settings.colorLabels}
        onClose={editing.closeEditor}
        onSave={editing.saveEdit}
        onDelete={editing.deleteFromEditor}
        scopeLabel={editing.editing?.occurrenceDate ? `${formatShortDate(editing.editing.occurrenceDate)}만` : undefined}
      />

      <RecurrenceScopeModal
        open={scope.prompt !== null}
        actionLabel={scope.prompt?.actionLabel ?? ""}
        occurrenceDate={scope.prompt?.occurrenceDate}
        allowFollowing={scope.prompt?.allowFollowing ?? false}
        onChoose={scope.choose}
        onCancel={scope.cancel}
      />

      <SearchModal
        open={searchOpen}
        todos={[...todos, ...feedTodos]}
        memos={memos}
        today={today}
        use24Hour={settings.use24Hour}
        colorLabels={settings.colorLabels}
        onPick={handleSearchPick}
        onPickMemo={handleSearchPickMemo}
        onClose={() => setSearchOpen(false)}
      />

      <StatsModal open={statsOpen} todos={todos} today={today} onClose={() => setStatsOpen(false)} />

      <ShortcutHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
};

export default CalendarPage;
