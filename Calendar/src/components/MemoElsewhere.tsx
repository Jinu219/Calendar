import React from "react";

interface MemoElsewhereProps {
  /** Bring the memo's own window forward. */
  onShow: () => void;
  /** Close that window and go on editing the memo here. */
  onMerge: () => void;
}

/** Shown in the memo window instead of a memo that is open in its own window. */
export const MemoElsewhere: React.FC<MemoElsewhereProps> = ({ onShow, onMerge }) => (
  <div className="memo-elsewhere">
    <p>따로 띄운 창에서 열려 있어요</p>
    <div className="memo-elsewhere-actions">
      <button
        type="button"
        className="memo-small-action-btn"
        onClick={onShow}
      >
        창 보기
      </button>
      <button
        type="button"
        className="memo-small-action-btn"
        onClick={onMerge}
        title="따로 띄운 창을 닫고 여기서 이어서 써요"
      >
        여기로 합치기
      </button>
    </div>
  </div>
);

export default MemoElsewhere;
