import React, { useRef } from "react";
import type { Memo } from "../types";
import { formatShortDate } from "../utils";

interface MemoTabsProps {
  memos: Memo[];
  activeMemoId: string;
  /** The memo has its own window (shown with ↗ on its tab). */
  isOpenElsewhere: (memoId: string) => boolean;
  onSelect: (memoId: string) => void;
  /** `fromId` was dropped on the tab of `toId`. */
  onReorder: (fromId: string, toId: string) => void;
  /** The tab was dragged out of the tabs: open the memo in its own window there. */
  onDetach: (memoId: string, screenX: number, screenY: number) => Promise<void>;
  onAdd: () => void;
}

type DragState = {
  memoId: string;
  startScreenX: number;
  startScreenY: number;
  droppedOnTab: boolean;
};

/** A tab dropped off the tabs at least this far away opens its own window. */
const DETACH_DISTANCE = 80;

/** The memo window's numbered tabs, plus the add button. */
export const MemoTabs: React.FC<MemoTabsProps> = ({
  memos,
  activeMemoId,
  isOpenElsewhere,
  onSelect,
  onReorder,
  onDetach,
  onAdd,
}) => {
  const dragStateRef = useRef<DragState | null>(null);

  const handleTabDragStart = (
    event: React.DragEvent<HTMLButtonElement>,
    targetMemoId: string
  ) => {
    dragStateRef.current = {
      memoId: targetMemoId,
      startScreenX: event.screenX,
      startScreenY: event.screenY,
      droppedOnTab: false,
    };

    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", targetMemoId);

    try {
      event.dataTransfer.setDragImage(event.currentTarget, 20, 20);
    } catch {
      // ignore drag image errors
    }
  };

  const handleTabDragOver = (event: React.DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };

  const handleTabDrop = (
    event: React.DragEvent<HTMLButtonElement>,
    targetMemoId: string
  ) => {
    event.preventDefault();

    const sourceMemoId =
      event.dataTransfer.getData("text/plain") ||
      dragStateRef.current?.memoId;

    if (dragStateRef.current) {
      dragStateRef.current.droppedOnTab = true;
    }

    if (!sourceMemoId || sourceMemoId === targetMemoId) return;

    onReorder(sourceMemoId, targetMemoId);
  };

  const handleTabDragEnd = async (event: React.DragEvent<HTMLButtonElement>) => {
    const dragState = dragStateRef.current;
    dragStateRef.current = null;

    if (!dragState || dragState.droppedOnTab) {
      return;
    }

    const distanceX = event.screenX - dragState.startScreenX;
    const distanceY = event.screenY - dragState.startScreenY;
    const distance = Math.sqrt(distanceX * distanceX + distanceY * distanceY);

    if (distance < DETACH_DISTANCE) {
      return;
    }

    await onDetach(
      dragState.memoId,
      event.screenX || dragState.startScreenX + 180,
      event.screenY || dragState.startScreenY + 80
    );
  };

  return (
    <div className="memo-tabs">
      {memos.map((memo, index) => (
        <button
          key={memo.id}
          type="button"
          draggable
          className={`memo-tab ${
            memo.id === activeMemoId ? "active" : ""
          }`}
          style={{ "--memo-tab-color": memo.color } as React.CSSProperties}
          onClick={() => onSelect(memo.id)}
          onDragStart={event => handleTabDragStart(event, memo.id)}
          onDragOver={handleTabDragOver}
          onDrop={event => handleTabDrop(event, memo.id)}
          onDragEnd={handleTabDragEnd}
          aria-label={`메모 ${index + 1}${memo.linkedDate ? `, ${formatShortDate(memo.linkedDate)}에 연결됨` : ""}`}
          aria-pressed={memo.id === activeMemoId}
          title="클릭하면 선택, 다른 번호 위에 놓으면 순서 변경, 밖으로 끌면 새 메모창"
        >
          {index + 1}
          {memo.linkedDate && <span className="memo-tab-pin" aria-hidden="true">📅</span>}
          {isOpenElsewhere(memo.id) && (
            <span className="memo-tab-out" aria-label="따로 띄운 창에서 열림">↗</span>
          )}
        </button>
      ))}

      <button
        type="button"
        className="memo-tab memo-add-tab"
        onClick={onAdd}
        aria-label="메모 추가"
        title="메모 추가"
      >
        +
      </button>
    </div>
  );
};

export default MemoTabs;
