// ═══════════════════════════════════════════════════════════
// SearchModal — find an item or a memo (Ctrl+F) and jump to it
// ═══════════════════════════════════════════════════════════

import React, { useMemo, useState } from "react";
import type { Memo, Todo } from "../types";
import {
  describeRepeat,
  findMemoLine,
  formatShortDate,
  getTodoStartDate,
  getTodoTimeLabel,
  listOccurrenceStarts,
  shiftDate,
} from "../utils";
import { ModalShell } from "./ModalShell";

interface SearchModalProps {
  open: boolean;
  todos: Todo[];
  memos: Memo[];
  today: string;
  use24Hour: boolean;
  colorLabels: Record<string, string>;
  onPick: (todo: Todo, date: string) => void;
  onPickMemo: (memoId: string) => void;
  onClose: () => void;
}

type SearchResult =
  | {
      kind: "todo";
      todo: Todo;
      /** The occurrence to jump to: the next one for a series, else the item's date. */
      date: string;
      upcoming: boolean;
    }
  | {
      kind: "memo";
      memo: Memo;
      /** 1-based, as on the memo tabs. */
      number: number;
      line: string;
    };

const MAX_RESULTS = 50;
const MAX_MEMO_RESULTS = 10;
const LOOKAHEAD_DAYS = 730;

const occurrenceToShow = (todo: Todo, today: string): string => {
  if (todo.repeat === "none") return getTodoStartDate(todo);

  const [next] = listOccurrenceStarts(todo, today, shiftDate(today, LOOKAHEAD_DAYS));
  return next ?? getTodoStartDate(todo);
};

const SearchModalContent: React.FC<Omit<SearchModalProps, "open">> = ({
  todos,
  memos,
  today,
  use24Hour,
  colorLabels,
  onPick,
  onPickMemo,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLocaleLowerCase("ko-KR");
    if (!q) return [];

    const todoResults: SearchResult[] = todos
      .filter(todo =>
        todo.title.toLocaleLowerCase("ko-KR").includes(q) ||
        todo.subtasks?.some(s => s.title.toLocaleLowerCase("ko-KR").includes(q)) ||
        (colorLabels[todo.color] ?? "").toLocaleLowerCase("ko-KR").includes(q)
      )
      .map(todo => {
        const date = occurrenceToShow(todo, today);
        return { kind: "todo" as const, todo, date, upcoming: date >= today };
      })
      // Upcoming first (soonest first), then the past (most recent first).
      .sort((a, b) =>
        a.upcoming !== b.upcoming
          ? (a.upcoming ? -1 : 1)
          : a.upcoming ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
      )
      .slice(0, MAX_RESULTS);

    // Memos after the items: the first matching line of each, as read.
    const memoResults: SearchResult[] = [];
    memos.forEach((memo, index) => {
      if (memoResults.length >= MAX_MEMO_RESULTS) return;
      const line = findMemoLine(memo.content, q);
      if (line !== null) memoResults.push({ kind: "memo", memo, number: index + 1, line });
    });

    return [...todoResults, ...memoResults];
  }, [query, todos, memos, today, colorLabels]);

  const pick = (result: SearchResult | undefined) => {
    if (!result) return;
    if (result.kind === "todo") onPick(result.todo, result.date);
    else onPickMemo(result.memo.id);
  };

  return (
    <ModalShell title="🔍 일정·메모 검색" onClose={onClose} className="search-modal">
      <div className="modal-body">
        <input
          className="todo-input modal-input"
          type="search"
          placeholder="제목, 체크리스트, 카테고리, 메모 내용으로 찾기"
          aria-label="검색어"
          aria-controls="search-results"
          aria-activedescendant={results[active] ? `search-result-${active}` : undefined}
          value={query}
          autoFocus
          onChange={e => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={e => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive(i => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive(i => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              pick(results[active]);
            }
          }}
        />

        {query.trim() && results.length === 0 && (
          <p className="todo-empty">찾는 일정이나 메모가 없어요.</p>
        )}

        <ul className="search-results" id="search-results" role="listbox" aria-label="검색 결과">
          {results.map((result, index) => {
            const isActive = index === active;
            const optionProps = {
              id: `search-result-${index}`,
              role: "option" as const,
              "aria-selected": isActive,
              onMouseEnter: () => setActive(index),
              onClick: () => pick(result),
            };

            if (result.kind === "memo") {
              return (
                <li key={`memo-${result.memo.id}`} {...optionProps} className={`search-result ${isActive ? "active" : ""}`}>
                  <span className="todo-color-bar" style={{ background: result.memo.color }} aria-hidden="true" />
                  <span className="search-result-title">{result.line}</span>
                  <span className="search-result-meta">
                    📝 메모 {result.number}
                    {result.memo.linkedDate && ` · ${formatShortDate(result.memo.linkedDate)}`}
                  </span>
                </li>
              );
            }

            const time = getTodoTimeLabel(result.todo, use24Hour);
            const repeat = result.todo.repeat !== "none" ? describeRepeat(result.todo) : "";

            return (
              <li
                key={result.todo.id}
                {...optionProps}
                className={`search-result ${isActive ? "active" : ""} ${result.upcoming ? "" : "past"}`}
              >
                <span className="todo-color-bar" style={{ background: result.todo.color }} aria-hidden="true" />
                <span className="search-result-title">{result.todo.title}</span>
                <span className="search-result-meta">
                  {formatShortDate(result.date)}
                  {time && ` · ${time}`}
                  {repeat && ` · ↻ ${repeat}`}
                  {result.todo.sourceId && " · 구독"}
                </span>
              </li>
            );
          })}
        </ul>

        <p className="sg-hint">↑↓로 고르고 Enter를 누르면 그 날짜로 이동하거나 메모를 엽니다.</p>
      </div>
    </ModalShell>
  );
};

export const SearchModal: React.FC<SearchModalProps> = ({ open, ...props }) =>
  open ? <SearchModalContent {...props} /> : null;

export default SearchModal;
