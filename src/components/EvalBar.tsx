import React from 'react';
import { formatEvalScore, type EvalScore } from '../engine/index.ts';

interface EvalBarProps {
  score: EvalScore | null;
  /** 0..100 from White's perspective */
  winPercent: number;
  flipped: boolean;
}

export const EvalBar: React.FC<EvalBarProps> = ({ score, winPercent, flipped }) => {
  const clamped = Math.max(3, Math.min(97, winPercent));
  const scaleY = clamped / 100;
  const label = score ? formatEvalScore(score) : '0.0';
  const whiteAdvantaged = score
    ? score.type === 'mate'
      ? score.value > 0
      : score.value >= 0
    : true;

  const whiteOnBottom = !flipped;
  const labelAtBottom = whiteOnBottom ? whiteAdvantaged : !whiteAdvantaged;

  return (
    <div
      className="eval-bar-shell"
      role="meter"
      aria-label="Konum değerlendirme çubuğu"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(winPercent)}
      title={`Değerlendirme: ${label}`}
    >
      <div
        className={`eval-bar-fill ${whiteOnBottom ? 'from-bottom' : 'from-top'}`}
        style={{ transform: `scaleY(${scaleY.toFixed(4)})` }}
      />
      <div className="eval-bar-midline" />
      <span
        className={`eval-bar-label ${labelAtBottom ? 'bottom' : 'top'} ${
          whiteAdvantaged ? 'on-light' : 'on-dark'
        }`}
      >
        {label}
      </span>
    </div>
  );
};
