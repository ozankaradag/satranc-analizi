import React, { useEffect, useMemo, useRef } from 'react';
import {
  formatEvalScore,
  type EvaluatedPly,
  type MoveClassification,
  type ParsedPly,
} from '../engine/index.ts';

interface MoveListProps {
  plies: ParsedPly[];
  evaluatedPlies: Map<number, EvaluatedPly>;
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

interface MoveRow {
  moveNumber: number;
  white?: ParsedPly;
  black?: ParsedPly;
}

function getInlineGlyph(
  cls: MoveClassification
): { text: string; color: string; title: string } | null {
  switch (cls) {
    case 'brilliant':
      return { text: '!!', color: 'var(--color-brilliant)', title: 'Parlak' };
    case 'best':
      return { text: '!', color: 'var(--color-best)', title: 'En İyi' };
    case 'inaccuracy':
      return { text: '?!', color: 'var(--color-inaccuracy)', title: 'Kusur' };
    case 'mistake':
      return { text: '?', color: 'var(--color-mistake)', title: 'Hata' };
    case 'blunder':
      return { text: '??', color: 'var(--color-blunder)', title: 'Büyük Hata' };
    default:
      return null;
  }
}

export const MoveList: React.FC<MoveListProps> = ({
  plies,
  evaluatedPlies,
  currentPly,
  onSelectPly,
}) => {
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);

  const rows = useMemo<MoveRow[]>(() => {
    const result: MoveRow[] = [];
    for (const ply of plies) {
      let row = result[result.length - 1];
      if (!row || row.moveNumber !== ply.moveNumber) {
        row = { moveNumber: ply.moveNumber };
        result.push(row);
      }
      if (ply.color === 'w') {
        row.white = ply;
      } else {
        row.black = ply;
      }
    }
    return result;
  }, [plies]);

  useEffect(() => {
    if (activeBtnRef.current) {
      activeBtnRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'auto',
      });
    }
  }, [currentPly]);

  const renderMoveCell = (ply?: ParsedPly) => {
    if (!ply) return <div />;
    const isActive = ply.ply === currentPly;
    const ev = evaluatedPlies.get(ply.ply);
    const glyph = ev ? getInlineGlyph(ev.classification) : null;

    return (
      <button
        type="button"
        ref={isActive ? activeBtnRef : undefined}
        className={`move-cell ${isActive ? 'active' : ''}`}
        onClick={() => onSelectPly(ply.ply)}
        title={
          ev?.reason
            ? `${ply.san} — ${ev.reason}`
            : glyph
              ? `${ply.san} — ${glyph.title}`
              : ply.san
        }
      >
        <span className="move-san-group">
          <span>{ply.san}</span>
          {glyph && (
            <span className="move-glyph" style={{ color: glyph.color }}>
              {glyph.text}
            </span>
          )}
        </span>
        {ev && (
          <span className="move-eval-inline">
            {formatEvalScore(ev.evalAfter)}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      <div className="movelist-head" aria-hidden="true">
        <span className="movelist-head-num">Hamle</span>
        <span className="movelist-head-col">Beyaz</span>
        <span className="movelist-head-col">Siyah</span>
      </div>
      <div className="movelist-wrap" aria-label="Hamle listesi">
        {rows.length === 0 ? (
          <div style={{ padding: '20px 14px', color: 'var(--color-muted)', fontSize: 13 }}>
            Hamle bulunamadı.
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.moveNumber} className="move-row">
              <span className="move-num">{row.moveNumber}</span>
              {renderMoveCell(row.white)}
              {renderMoveCell(row.black)}
            </div>
          ))
        )}
      </div>
    </>
  );
};
