import React, { useMemo } from 'react';
import {
  formatEvalScore,
  type EvaluatedPly,
  type MoveClassification,
} from '../engine/index.ts';

interface EvalGraphProps {
  totalPlies: number;
  evaluatedPlies: Map<number, EvaluatedPly>;
  initialWinPercent?: number;
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

const WIDTH = 420;
const HEIGHT = 94;
const PAD_X = 0;
const PAD_Y = 5;

function glyphToken(cls: MoveClassification): string | null {
  switch (cls) {
    case 'inaccuracy':
      return 'var(--color-inaccuracy)';
    case 'mistake':
      return 'var(--color-mistake)';
    case 'blunder':
      return 'var(--color-blunder)';
    default:
      return null;
  }
}

export const EvalGraph: React.FC<EvalGraphProps> = ({
  totalPlies,
  evaluatedPlies,
  initialWinPercent = 50,
  currentPly,
  onSelectPly,
}) => {
  const usableW = WIDTH - PAD_X * 2;
  const usableH = HEIGHT - PAD_Y * 2;
  const midY = PAD_Y + usableH / 2;

  const points = useMemo(() => {
    const pts: Array<{
      ply: number;
      x: number;
      y: number;
      evaluated?: EvaluatedPly;
    }> = [];

    if (totalPlies === 0) return pts;

    pts.push({
      ply: 0,
      x: PAD_X,
      y: PAD_Y + ((100 - initialWinPercent) / 100) * usableH,
    });

    for (let ply = 1; ply <= totalPlies; ply++) {
      const ev = evaluatedPlies.get(ply);
      if (!ev) continue;
      const x = PAD_X + (ply / totalPlies) * usableW;
      const clampedWin = Math.max(2, Math.min(98, ev.winPercentAfter));
      const y = PAD_Y + ((100 - clampedWin) / 100) * usableH;
      pts.push({ ply, x, y, evaluated: ev });
    }

    return pts;
  }, [totalPlies, evaluatedPlies, initialWinPercent, usableW, usableH]);

  const hasData = points.length > 1;

  const linePath = useMemo(() => {
    if (!hasData) return '';
    return points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
  }, [points, hasData]);

  const areaPath = useMemo(() => {
    if (!hasData) return '';
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${midY.toFixed(1)} L ${first.x.toFixed(1)} ${midY.toFixed(1)} Z`;
  }, [linePath, points, hasData, midY]);

  const activePoint = useMemo(() => {
    if (totalPlies === 0) return null;
    const found = points.find((p) => p.ply === currentPly);
    if (found) return found;
    return {
      ply: currentPly,
      x: PAD_X + (currentPly / totalPlies) * usableW,
      y: midY,
    };
  }, [points, currentPly, totalPlies, usableW, midY]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (totalPlies === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * WIDTH;
    const ratio = Math.max(0, Math.min(1, (relX - PAD_X) / usableW));
    onSelectPly(Math.round(ratio * totalPlies));
  };

  return (
    <div className="eval-graph-strip">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="eval-graph-svg"
        onClick={handleSvgClick}
        role="img"
        aria-label="Hamlelere göre üstünlük grafiği"
      >
        <defs>
          <clipPath id="clip-white-adv">
            <rect x="0" y="0" width={WIDTH} height={midY} />
          </clipPath>
          <clipPath id="clip-black-adv">
            <rect x="0" y={midY} width={WIDTH} height={HEIGHT - midY} />
          </clipPath>
        </defs>

        {/* Equilibrium center hairline */}
        <line
          x1={0}
          y1={midY}
          x2={WIDTH}
          y2={midY}
          stroke="var(--color-rule-2)"
          strokeWidth="1"
        />

        {hasData && (
          <>
            <path
              d={areaPath}
              fill="var(--color-graph-white)"
              clipPath="url(#clip-white-adv)"
            />
            <path
              d={areaPath}
              fill="var(--color-graph-black)"
              clipPath="url(#clip-black-adv)"
            />
            <path
              d={linePath}
              fill="none"
              stroke="var(--color-ink-2)"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </>
        )}

        {/* Mistake & Blunder markers */}
        {points.map((p) => {
          const ev = p.evaluated;
          if (!ev) return null;
          const color = glyphToken(ev.classification);
          if (!color) return null;
          return (
            <circle
              key={`mark-${p.ply}`}
              cx={p.x}
              cy={p.y}
              r={ev.classification === 'blunder' ? 3.3 : 2.6}
              fill={color}
            >
              <title>{`${ev.moveNumber}.${ev.color === 'b' ? '..' : ''} ${ev.san} (${formatEvalScore(ev.evalAfter)})`}</title>
            </circle>
          );
        })}

        {/* Active Ply Cursor */}
        {activePoint && (
          <g style={{ pointerEvents: 'none' }}>
            <line
              x1={activePoint.x}
              y1={0}
              x2={activePoint.x}
              y2={HEIGHT}
              stroke="var(--color-accent)"
              strokeWidth="1.5"
            />
            {hasData && (
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r={3.5}
                fill="var(--color-accent)"
              />
            )}
          </g>
        )}

        {!hasData && (
          <text
            x={WIDTH / 2}
            y={midY + 4}
            textAnchor="middle"
            fill="var(--color-muted)"
            fontSize="12"
            fontWeight="500"
            fontFamily="var(--font-display)"
          >
            Üstünlük grafiği
          </text>
        )}
      </svg>
    </div>
  );
};
