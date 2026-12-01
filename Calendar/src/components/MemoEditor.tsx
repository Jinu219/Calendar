import React, { useCallback, useEffect, useRef } from "react";
import {
  continueList,
  cycleHeading,
  indentSelection,
  toggleInlineMark,
  toggleLineFormat,
  type MemoEdit,
} from "../utils";

interface MemoEditorProps {
  content: string;
  /** New text for the memo (typing, or an edit the browser could not insert). */
  onChange: (content: string) => void;
  /** The textarea has focus; the format toolbar shows only then. */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  /** Where to put the caret when editing starts from the formatted view (used once). */
  pendingCaretRef: React.RefObject<number | null>;
}

const MEMO_PLACEHOLDER =
  "오늘 기억할 것, 공부 메모, 작업 아이디어를 적어보세요.\n" +
  "# 제목 · - 목록 · - [ ] 체크 · **굵게** · ~~취소~~\n" +
  "주소(https://…)는 링크로 · Tab 들여쓰기 · Esc 편집 끝";

type EditMaker = (value: string, start: number, end: number) => MemoEdit | null;

/** Formatting buttons and their shortcuts, shown while editing. */
const FORMAT_BUTTONS: { label: string; title: string; className?: string; make: EditMaker }[] = [
  { label: "H", title: "제목 (누를 때마다 큰 제목 → 중간 → 작게 → 본문) · Ctrl+1·2·3", make: cycleHeading },
  { label: "B", title: "굵게 · Ctrl+B", className: "memo-b", make: (v, s, e) => toggleInlineMark(v, s, e, "**") },
  { label: "I", title: "기울임 · Ctrl+I", className: "memo-i", make: (v, s, e) => toggleInlineMark(v, s, e, "*") },
  { label: "S", title: "취소선 · Ctrl+Shift+S", className: "memo-s", make: (v, s, e) => toggleInlineMark(v, s, e, "~~") },
  { label: "•", title: "글머리 목록", make: (v, s, e) => toggleLineFormat(v, s, e, "bullet") },
  { label: "☑", title: "체크리스트", make: (v, s, e) => toggleLineFormat(v, s, e, "check") },
];

/** Editor shortcuts; Tab and Shift+Tab indent. */
const shortcutEdit = (event: React.KeyboardEvent<HTMLTextAreaElement>): EditMaker | null => {
  const ctrl = event.ctrlKey || event.metaKey;
  if (event.key === "Tab" && !ctrl && !event.altKey) {
    return (v, s, e) => indentSelection(v, s, e, event.shiftKey);
  }
  if (!ctrl || event.altKey) return null;

  const key = event.key.toLowerCase();
  if (!event.shiftKey && key === "b") return FORMAT_BUTTONS[1].make;
  if (!event.shiftKey && key === "i") return FORMAT_BUTTONS[2].make;
  if (event.shiftKey && event.code === "KeyS") return FORMAT_BUTTONS[3].make;
  if (!event.shiftKey && (key === "1" || key === "2" || key === "3")) {
    return (v, s, e) => toggleLineFormat(v, s, e, `h${key}` as "h1" | "h2" | "h3");
  }
  return null;
};

/** The memo's plain text in a textarea, with the format toolbar while it has focus. */
export const MemoEditor: React.FC<MemoEditorProps> = ({
  content,
  onChange,
  editing,
  onEditingChange,
  pendingCaretRef,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  /**
   * Apply an edit through the browser's own text insertion, so it fires the
   * normal input event (→ onChange) and Ctrl+Z can undo it.
   */
  const applyEdit = useCallback((edit: MemoEdit) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.focus();
    textarea.setSelectionRange(edit.from, edit.to);
    const applied = edit.insert
      ? document.execCommand("insertText", false, edit.insert)
      : edit.from === edit.to || document.execCommand("delete");

    if (!applied) {
      const value = textarea.value;
      onChange(value.slice(0, edit.from) + edit.insert + value.slice(edit.to));
      requestAnimationFrame(() => textarea.setSelectionRange(edit.selStart, edit.selEnd));
      return;
    }

    textarea.setSelectionRange(edit.selStart, edit.selEnd);
  }, [onChange]);

  const runFormat = (make: EditMaker) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const edit = make(textarea.value, textarea.selectionStart, textarea.selectionEnd);
    if (edit) applyEdit(edit);
  };

  // Coming from the formatted view: focus the editor at the clicked line.
  useEffect(() => {
    if (!editing) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (document.activeElement !== textarea) textarea.focus();
    if (pendingCaretRef.current !== null) {
      const caret = Math.min(pendingCaretRef.current, textarea.value.length);
      pendingCaretRef.current = null;
      textarea.setSelectionRange(caret, caret);
    }
  }, [editing, pendingCaretRef]);

  // Enter in a list starts the next item. Handled on the line break itself
  // (not keydown) so Korean input finishing a syllable with Enter still works.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const handleBeforeInput = (event: InputEvent) => {
      if (event.inputType !== "insertLineBreak" && event.inputType !== "insertParagraph") return;
      if (event.isComposing || textarea.selectionStart !== textarea.selectionEnd) return;
      const edit = continueList(textarea.value, textarea.selectionStart);
      if (!edit) return;
      event.preventDefault();
      applyEdit(edit);
    };

    textarea.addEventListener("beforeinput", handleBeforeInput);
    return () => textarea.removeEventListener("beforeinput", handleBeforeInput);
  }, [applyEdit]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Leave keys to the IME while a Korean syllable is being composed.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;

    if (event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }

    const make = shortcutEdit(event);
    if (!make) return;
    event.preventDefault();
    runFormat(make);
  };

  return (
    <>
      <textarea
        ref={textareaRef}
        className="memo-textarea"
        value={content}
        onChange={event => onChange(event.target.value)}
        onFocus={() => onEditingChange(true)}
        onBlur={() => onEditingChange(false)}
        onKeyDown={handleKeyDown}
        placeholder={MEMO_PLACEHOLDER}
        aria-label="메모 내용 (Tab 들여쓰기, Esc 편집 끝)"
        spellCheck={false}
      />

      {editing && (
        <div className="memo-toolbar memo-format-bar" role="toolbar" aria-label="서식">
          <div className="memo-format-list">
            {FORMAT_BUTTONS.map(button => (
              <button
                key={button.label}
                type="button"
                className={`memo-icon-btn ${button.className ?? ""}`}
                // Keep the caret in the memo while formatting.
                onMouseDown={event => event.preventDefault()}
                onClick={() => runFormat(button.make)}
                title={button.title}
                aria-label={button.title}
              >
                {button.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="memo-small-action-btn"
            onClick={() => textareaRef.current?.blur()}
            title="편집 끝 (Esc)"
          >
            완료
          </button>
        </div>
      )}
    </>
  );
};

export default MemoEditor;
