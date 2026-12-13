import React, { useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { ChessPieceSvg, type PieceCode } from './ChessPieces.tsx';

export type BoardTheme = 'ice' | 'wood' | 'green';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  opacity?: number;
}

export interface SquareBadge {
  square: string;
  symbol: string;
  color: string;
  title?: string;
}

interface ChessBoardProps {
  fen: string;
  flipped: boolean;
  boardTheme: BoardTheme;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  badge?: SquareBadge | null;
  onUserMove?: (from: string, to: string) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

function squareToGrid(sq: string, flipped: boolean): { col: number; row: number } {
  const fileIdx = sq.charCodeAt(0) - 97;
  const rankIdx = 8 - Number(sq[1]);
  return {
    col: flipped ? 7 - fileIdx : fileIdx,
    row: flipped ? 7 - rankIdx : rankIdx,
  };
}

function gridToSquare(col: number, row: number, flipped: boolean): string {
  const fileIdx = flipped ? 7 - col : col;
  const rankIdx = flipped ? 7 - row : row;
  return `${FILES[fileIdx]}${RANKS[rankIdx]}`;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  flipped,
  boardTheme,
  lastMove,
  arrows = [],
  badge,
  onUserMove,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    from: string;
    piece: PieceCode;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const pieceMap = useMemo(() => {
    const map = new Map<string, PieceCode>();
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (cell) {
          const code = `${cell.color}${cell.type.toUpperCase()}` as PieceCode;
          map.set(cell.square, code);
        }
      }
    }
    return map;
  }, [chess]);

  const checkedKingSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    const targetPiece = `${turn}K` as PieceCode;
    for (const [sq, p] of pieceMap.entries()) {
      if (p === targetPiece) return sq;
    }
    return null;
  }, [chess, pieceMap]);

  const activeSourceSquare = dragState?.from ?? selectedSquare;
  const legalTargets = useMemo(() => {
    const set = new Set<string>();
    if (!activeSourceSquare) return set;
    try {
      const moves = chess.moves({ square: activeSourceSquare as Square, verbose: true });
      for (const m of moves) {
        set.add(m.to);
      }
    } catch {
      // ignore invalid square
    }
    return set;
  }, [chess, activeSourceSquare]);

  const clientToSvgCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 800,
      y: ((clientY - rect.top) / rect.height) * 800,
    };
  };

  const coordsToSquare = (x: number, y: number): string | null => {
    const col = Math.floor(x / 100);
    const row = Math.floor(y / 100);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return gridToSquare(col, row, flipped);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !onUserMove) return;
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (!pt) return;
    const sq = coordsToSquare(pt.x, pt.y);
    if (!sq) return;

    if (selectedSquare && legalTargets.has(sq)) {
      onUserMove(selectedSquare, sq);
      setSelectedSquare(null);
      return;
    }

    const piece = pieceMap.get(sq);
    if (piece && piece[0] === chess.turn()) {
      setSelectedSquare(sq);
      setDragState({
        from: sq,
        piece,
        x: pt.x,
        y: pt.y,
        moved: false,
      });
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      setSelectedSquare(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (!pt) return;
    setDragState((prev) =>
      prev
        ? {
            ...prev,
            x: pt.x,
            y: pt.y,
            moved: prev.moved || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 4,
          }
        : null
    );
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (pt && onUserMove) {
      const targetSq = coordsToSquare(pt.x, pt.y);
      if (targetSq && targetSq !== dragState.from && legalTargets.has(targetSq)) {
        onUserMove(dragState.from, targetSq);
        setSelectedSquare(null);
      }
    }
    setDragState(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const squares = useMemo(() => {
    const list: Array<{
      sq: string;
      col: number;
      row: number;
      isLight: boolean;
      rankLabel?: string;
      fileLabel?: string;
    }> = [];

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const sq = gridToSquare(col, row, flipped);
        const fileIdx = sq.charCodeAt(0) - 97;
        const rankIdx = 8 - Number(sq[1]);
        const isLight = (fileIdx + rankIdx) % 2 === 0;
        list.push({
          sq,
          col,
          row,
          isLight,
          rankLabel: col === 7 ? sq[1] : undefined,
          fileLabel: row === 7 ? sq[0] : undefined,
        });
      }
    }
    return list;
  }, [flipped]);

  const themeClass =
    boardTheme === 'wood'
      ? 'board-theme-wood'
      : boardTheme === 'green'
        ? 'board-theme-green'
        : '';

  return (
    <div className={`chessboard-wrap ${themeClass}`} aria-label="Satranç tahtası">
      <svg
        ref={svgRef}
        viewBox="0 0 800 800"
        className="chessboard-svg"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragState(null)}
        role="img"
        aria-label="Etkileşimli satranç tahtası"
      >
        <defs>
          <radialGradient id="check-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--color-check-inner)" />
            <stop offset="60%" stopColor="var(--color-check-mid)" />
            <stop offset="100%" stopColor="var(--color-check-outer)" />
          </radialGradient>
        </defs>

        {/* Squares */}
        {squares.map(({ sq, col, row, isLight, rankLabel, fileLabel }) => {
          const isLastMove = lastMove?.from === sq || lastMove?.to === sq;
          const isSelected = selectedSquare === sq;

          let fill = isLight ? 'var(--sq-light)' : 'var(--sq-dark)';
          if (isLastMove) {
            fill = isLight ? 'var(--sq-last-light)' : 'var(--sq-last-dark)';
          }
          if (isSelected) {
            fill = isLight ? 'var(--sq-select-light)' : 'var(--sq-select-dark)';
          }

          const coordColor = isLight ? 'var(--coord-on-light)' : 'var(--coord-on-dark)';

          return (
            <g key={sq}>
              <rect
                x={col * 100}
                y={row * 100}
                width={100}
                height={100}
                fill={fill}
              />
              {checkedKingSquare === sq && (
                <rect
                  x={col * 100}
                  y={row * 100}
                  width={100}
                  height={100}
                  fill="url(#check-glow)"
                />
              )}
              {rankLabel && (
                <text
                  x={col * 100 + 94}
                  y={row * 100 + 16}
                  fill={coordColor}
                  fontSize="13"
                  fontWeight="600"
                  fontFamily="var(--font-display)"
                  textAnchor="end"
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {rankLabel}
                </text>
              )}
              {fileLabel && (
                <text
                  x={col * 100 + 5}
                  y={row * 100 + 94}
                  fill={coordColor}
                  fontSize="13"
                  fontWeight="600"
                  fontFamily="var(--font-display)"
                  style={{ userSelect: 'none', pointerEvents: 'none' }}
                >
                  {fileLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Legal move indicators */}
        {Array.from(legalTargets).map((sq) => {
          const { col, row } = squareToGrid(sq, flipped);
          const cx = col * 100 + 50;
          const cy = row * 100 + 50;
          const isCapture = pieceMap.has(sq);

          if (isCapture) {
            return (
              <circle
                key={`target-${sq}`}
                cx={cx}
                cy={cy}
                r={44}
                fill="none"
                stroke="var(--color-legal)"
                strokeWidth={8}
                style={{ pointerEvents: 'none' }}
              />
            );
          }

          return (
            <circle
              key={`target-${sq}`}
              cx={cx}
              cy={cy}
              r={14}
              fill="var(--color-legal)"
              style={{ pointerEvents: 'none' }}
            />
          );
        })}

        {/* Pieces */}
        {Array.from(pieceMap.entries()).map(([sq, piece]) => {
          if (dragState && dragState.moved && dragState.from === sq) {
            return null;
          }
          const { col, row } = squareToGrid(sq, flipped);
          return (
            <ChessPieceSvg
              key={`${sq}-${piece}`}
              piece={piece}
              x={col * 100 + 3}
              y={row * 100 + 3}
              size={94}
            />
          );
        })}

        {/* Analysis Arrows */}
        {arrows.map((arrow, idx) => {
          if (!arrow.from || !arrow.to || arrow.from === arrow.to) return null;
          const fromG = squareToGrid(arrow.from, flipped);
          const toG = squareToGrid(arrow.to, flipped);
          const x1 = fromG.col * 100 + 50;
          const y1 = fromG.row * 100 + 50;
          const x2 = toG.col * 100 + 50;
          const y2 = toG.row * 100 + 50;

          const dx = x2 - x1;
          const dy = y2 - y1;
          const len = Math.hypot(dx, dy);
          if (len < 10) return null;

          const ux = dx / len;
          const uy = dy / len;
          const px = -uy;
          const py = ux;

          const startOffset = 22;
          const headLen = 32;
          const headHalfW = 20;
          const shaftHalfW = 7;

          const sx = x1 + ux * startOffset;
          const sy = y1 + uy * startOffset;
          const tipX = x2 - ux * 6;
          const tipY = y2 - uy * 6;
          const baseX = tipX - ux * headLen;
          const baseY = tipY - uy * headLen;

          const points = [
            `${sx + px * shaftHalfW},${sy + py * shaftHalfW}`,
            `${baseX + px * shaftHalfW},${baseY + py * shaftHalfW}`,
            `${baseX + px * headHalfW},${baseY + py * headHalfW}`,
            `${tipX},${tipY}`,
            `${baseX - px * headHalfW},${baseY - py * headHalfW}`,
            `${baseX - px * shaftHalfW},${baseY - py * shaftHalfW}`,
            `${sx - px * shaftHalfW},${sy - py * shaftHalfW}`,
          ].join(' ');

          return (
            <polygon
              key={`arrow-${idx}-${arrow.from}-${arrow.to}`}
              points={points}
              fill={arrow.color}
              fillOpacity={arrow.opacity ?? 0.78}
              style={{ pointerEvents: 'none' }}
            />
          );
        })}

        {/* Unobtrusive destination glyph badge */}
        {badge && badge.square && (() => {
          const { col, row } = squareToGrid(badge.square, flipped);
          const cx = col * 100 + 84;
          const cy = row * 100 + 16;
          return (
            <g style={{ pointerEvents: 'none' }}>
              {badge.title && <title>{badge.title}</title>}
              <circle cx={cx} cy={cy} r={13} fill={badge.color} />
              <text
                x={cx}
                y={cy + 4.5}
                textAnchor="middle"
                fill="var(--color-accent-ink)"
                fontSize={badge.symbol.length > 1 ? '11.5' : '13'}
                fontWeight="600"
                fontFamily="var(--font-display)"
              >
                {badge.symbol}
              </text>
            </g>
          );
        })()}

        {/* Dragged Piece */}
        {dragState && dragState.moved && (
          <ChessPieceSvg
            piece={dragState.piece}
            x={dragState.x - 49}
            y={dragState.y - 49}
            size={98}
          />
        )}
      </svg>
    </div>
  );
};
