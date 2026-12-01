import React, { useRef, useState } from "react";
import { COLOR_NAMES, MEMO_COLORS } from "../constants";
import { useDismiss } from "../hooks/useDismiss";

interface MemoColorPickerProps {
  value: string;
  onChange: (color: string) => void;
}

/** One swatch button that opens the memo colors, so the toolbar stays one row. */
export const MemoColorPicker: React.FC<MemoColorPickerProps> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const name = COLOR_NAMES[value] ?? value;

  useDismiss(rootRef, open, () => setOpen(false));

  return (
    <div className="memo-color-picker" ref={rootRef}>
      <button
        type="button"
        className="memo-icon-btn memo-color-current"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`메모 색상: ${name}`}
        title="메모 색상"
        onClick={() => setOpen(prev => !prev)}
      >
        <span className="memo-color-dot" style={{ backgroundColor: value }} aria-hidden="true" />
      </button>

      {open && (
        <div className="memo-color-popover" role="radiogroup" aria-label="메모 색상">
          {MEMO_COLORS.map(color => (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={value === color}
              className={`memo-color-dot ${value === color ? "active" : ""}`}
              style={{ backgroundColor: color }}
              onClick={() => {
                onChange(color);
                setOpen(false);
              }}
              title={COLOR_NAMES[color] ?? color}
              aria-label={COLOR_NAMES[color] ?? color}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default MemoColorPicker;
