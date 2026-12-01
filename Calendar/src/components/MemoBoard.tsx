import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MEMO_FOCUS_KEY } from "../constants";
import { useMemos, useToast } from "../hooks";
import { closeCurrentMemoWindow, useDetachedMemoWindows } from "../hooks/useDetachedMemoWindows";
import { useStorageListener } from "../hooks/useSharedStorage";
import { useMemoDeleteUndo } from "../hooks/useMemoDeleteUndo";
import { lineEndOffset, openExternalUrl, toggleChecklistLine } from "../utils";
import { MemoColorPicker } from "./MemoColorPicker";
import { MemoEditor } from "./MemoEditor";
import { MemoElsewhere } from "./MemoElsewhere";
import { MemoRichView } from "./MemoRichView";
import { MemoTabs } from "./MemoTabs";
import { Toast } from "./Toast";

interface MemoBoardProps {
  memoId?: string;
  detached?: boolean;
}

/** "id|timestamp" → id (the timestamp makes re-focusing the same memo fire again). */
const readFocusRequest = (value: string | null): string | null => value?.split("|")[0] || null;

/**
 * The memo pad: tabs (memo window only), the active memo — formatted view or
 * editor — and its toolbar. A detached window shows just the memo `memoId`.
 */
export const MemoBoard: React.FC<MemoBoardProps> = ({ memoId, detached = false }) => {
  const { memos, addMemo, updateMemo, deleteMemo, restoreMemo, moveMemo } = useMemos();
  const { toast, showToast, dismissToast } = useToast();

  // The memo shows formatted until it is clicked; then the plain text is edited.
  const [editing, setEditing] = useState(false);
  const pendingCaretRef = useRef<number | null>(null);
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  const visibleMemos = useMemo(
    () => (memoId ? memos.filter(memo => memo.id === memoId) : memos),
    [memos, memoId]
  );

  const [activeMemoId, setActiveMemoId] = useState<string | null>(
    () => memoId ?? readFocusRequest(localStorage.getItem(MEMO_FOCUS_KEY))
  );

  const activeMemo = useMemo(() => {
    return (
      visibleMemos.find(memo => memo.id === activeMemoId) ||
      visibleMemos[0] ||
      memos.find(memo => memo.id === memoId)
    );
  }, [visibleMemos, activeMemoId, memos, memoId]);

  useEffect(() => {
    if (memoId) {
      setActiveMemoId(memoId);
      return;
    }

    if (!activeMemoId || !visibleMemos.some(memo => memo.id === activeMemoId)) {
      setActiveMemoId(visibleMemos[0]?.id ?? null);
    }
  }, [activeMemoId, visibleMemos, memoId]);

  // The main window asks to show a memo (e.g. one linked to a day in the todo panel).
  useStorageListener(MEMO_FOCUS_KEY, raw => {
    if (detached) return;
    const requested = readFocusRequest(raw);
    if (requested) setActiveMemoId(requested);
  }, { includeClear: false });

  const { isOpenElsewhere, createDetachedMemoWindow, showDetachedMemo, mergeDetachedMemo } =
    useDetachedMemoWindows(detached, showToast);

  const deleteMemoWithUndo = useMemoDeleteUndo({
    memos,
    deleteMemo,
    restoreMemo,
    toast,
    showToast,
    detached,
    onRestore: setActiveMemoId,
  });

  const activeMemoKey = activeMemo?.id;
  const setActiveContent = useCallback((content: string) => {
    if (activeMemoKey) updateMemo(activeMemoKey, { content });
  }, [activeMemoKey, updateMemo]);

  const handleAddMemo = () => {
    const newMemoId = addMemo();
    setActiveMemoId(newMemoId);
  };

  const handleReorder = (fromId: string, toId: string) => {
    moveMemo(fromId, toId);
    setActiveMemoId(fromId);
  };

  const startEditingAt = (lineIndex: number) => {
    if (!activeMemo) return;
    pendingCaretRef.current = lineEndOffset(activeMemo.content, lineIndex);
    setEditing(true);
  };

  if (!activeMemo) {
    return (
      <section className="memo-board memo-board-empty">
        {detached ? (
          <p className="memo-empty-note">지운 메모예요</p>
        ) : (
          <button
            type="button"
            className="memo-empty-add-btn"
            onClick={handleAddMemo}
          >
            + 메모 만들기
          </button>
        )}
        <Toast toast={toast} onDismiss={dismissToast} />
      </section>
    );
  }

  // A memo shown in its own window isn't edited here too.
  const openElsewhere = isOpenElsewhere(activeMemo.id);
  const showEditor = !openElsewhere && (editing || !activeMemo.content.trim());

  return (
    <section
      className={`memo-board ${detached ? "detached" : ""}`}
      style={{ "--active-memo-color": activeMemo.color } as React.CSSProperties}
    >
      {!detached && (
        <MemoTabs
          memos={visibleMemos}
          activeMemoId={activeMemo.id}
          isOpenElsewhere={isOpenElsewhere}
          onSelect={setActiveMemoId}
          onReorder={handleReorder}
          onDetach={createDetachedMemoWindow}
          onAdd={handleAddMemo}
        />
      )}

      <div className="memo-paper">
        {openElsewhere ? (
          <MemoElsewhere
            onShow={() => showDetachedMemo(activeMemo.id)}
            onMerge={() => void mergeDetachedMemo(activeMemo.id)}
          />
        ) : (
        <>
        {(activeMemo.linkedDate || datePickerOpen) && (
          <div className="memo-date-row">
            <span aria-hidden="true">📅</span>
            <input
              type="date"
              className="memo-date-input"
              aria-label="메모를 연결할 날짜"
              value={activeMemo.linkedDate ?? ""}
              onChange={e => updateMemo(activeMemo.id, { linkedDate: e.target.value || undefined })}
            />
            {activeMemo.linkedDate && (
              <button
                type="button"
                className="memo-date-clear"
                aria-label="날짜 연결 해제"
                title="날짜 연결 해제"
                onClick={() => {
                  updateMemo(activeMemo.id, { linkedDate: undefined });
                  setDatePickerOpen(false);
                }}
              >
                ×
              </button>
            )}
          </div>
        )}

        {/* While editing, MemoEditor shows the format toolbar in place of the one below. */}
        {showEditor ? (
          <MemoEditor
            content={activeMemo.content}
            onChange={setActiveContent}
            editing={editing}
            onEditingChange={setEditing}
            pendingCaretRef={pendingCaretRef}
          />
        ) : (
          <MemoRichView
            content={activeMemo.content}
            onEditLine={startEditingAt}
            onToggleCheck={index => updateMemo(activeMemo.id, { content: toggleChecklistLine(activeMemo.content, index) })}
            onOpenLink={href => {
              openExternalUrl(href).catch(error => showToast(`링크를 열지 못했어요: ${String(error)}`));
            }}
          />
        )}

        {!editing && (
        <div className="memo-toolbar">
          <div className="memo-action-list">
            <MemoColorPicker
              value={activeMemo.color}
              onChange={color => updateMemo(activeMemo.id, { color })}
            />
            <button
              type="button"
              className={`memo-icon-btn ${activeMemo.linkedDate ? "active" : ""}`}
              onClick={() => setDatePickerOpen(prev => !prev)}
              title="날짜에 연결 — 달력과 할 일 패널에 표시돼요"
              aria-label="날짜에 연결"
            >
              📅
            </button>
          </div>

          <div className="memo-action-list">
            {detached && (
              <button
                type="button"
                className="memo-small-action-btn"
                onClick={closeCurrentMemoWindow}
                title="이 메모창 닫기"
              >
                닫기
              </button>
            )}

            <button
              type="button"
              className="memo-delete-btn"
              onClick={() => void deleteMemoWithUndo(activeMemo)}
              title="현재 메모 삭제"
            >
              삭제
            </button>
          </div>
        </div>
        )}
        </>
        )}
      </div>

      <Toast toast={toast} onDismiss={dismissToast} />
    </section>
  );
};

export default MemoBoard;
