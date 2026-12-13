import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { scoreToCappedCp } from './math.ts';
import type { EvalScore, MoveClassification, Side } from './types.ts';

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAME_TR: Record<PieceSymbol, string> = {
  p: 'piyon',
  n: 'at',
  b: 'fil',
  r: 'kale',
  q: 'vezir',
  k: 'şah',
};

const PIECE_NAME_TR_CAP: Record<PieceSymbol, string> = {
  p: 'Piyon',
  n: 'At',
  b: 'Fil',
  r: 'Kale',
  q: 'Vezir',
  k: 'Şah',
};

function oppositeColor(color: Side): Side {
  return color === 'w' ? 'b' : 'w';
}

function isForcedMateFor(score: EvalScore, color: Side): boolean {
  if (score.type !== 'mate' || score.value === 0) return false;
  return color === 'w' ? score.value > 0 : score.value < 0;
}

function getMoverCp(score: EvalScore, color: Side): number {
  const cp = scoreToCappedCp(score, 1000);
  return color === 'w' ? cp : -cp;
}

function getMoverWinPercent(winPercentWhite: number, color: Side): number {
  return color === 'w' ? winPercentWhite : 100 - winPercentWhite;
}

interface SacrificeInfo {
  piece: PieceSymbol;
  square: Square;
  isMovedPiece: boolean;
}

/**
 * Inspects legal opponent captures in `fenAfter` to find if the mover sacrificed
 * or left a non-pawn piece en prise (undefended or attacked by a lesser piece).
 */
function findEnPrisePiece(
  fenBefore: string,
  fenAfter: string,
  from: string,
  to: string,
  moverColor: Side
): SacrificeInfo | null {
  const chessBefore = new Chess(fenBefore);
  const chessAfter = new Chess(fenAfter);
  const oppColor = oppositeColor(moverColor);

  const movedPiece = chessAfter.get(to as Square);
  const capturedPiece = chessBefore.get(to as Square);
  const capturedValue = capturedPiece ? PIECE_VALUE[capturedPiece.type] : 0;

  // Map every square to the lowest-value opponent piece that can legally capture there
  const oppMoves = chessAfter.moves({ verbose: true });
  const lowestAttackerBySq = new Map<string, number>();
  for (const m of oppMoves) {
    if (!m.captured) continue;
    const val = PIECE_VALUE[m.piece];
    const prev = lowestAttackerBySq.get(m.to);
    if (prev === undefined || val < prev) {
      lowestAttackerBySq.set(m.to, val);
    }
  }

  // 1) Check the moved piece itself (must be non-pawn/non-king and not an equal/winning trade)
  if (movedPiece && movedPiece.color === moverColor) {
    const movedVal = PIECE_VALUE[movedPiece.type];
    if (movedVal >= 3 && capturedValue < movedVal) {
      const lowestOpp = lowestAttackerBySq.get(to);
      if (lowestOpp !== undefined) {
        const isDefended = chessAfter.isAttacked(to as Square, moverColor);
        if (!isDefended || lowestOpp < movedVal) {
          return {
            piece: movedPiece.type,
            square: to as Square,
            isMovedPiece: true,
          };
        }
      }
    }
  }

  // 2) Check another friendly non-pawn piece newly left en prise in fenAfter
  const board = chessAfter.board();
  let bestOther: SacrificeInfo | null = null;
  let bestOtherVal = 0;

  for (const row of board) {
    for (const cell of row) {
      if (!cell || cell.color !== moverColor) continue;
      if (cell.square === to || cell.square === from) continue;
      const val = PIECE_VALUE[cell.type];
      if (val < 3) continue;

      const lowestOpp = lowestAttackerBySq.get(cell.square);
      if (lowestOpp === undefined) continue;

      const isDefendedAfter = chessAfter.isAttacked(cell.square, moverColor);
      const isEnPriseAfter = !isDefendedAfter || lowestOpp < val;
      if (!isEnPriseAfter) continue;

      // Verify it was NOT already undefended & attacked in fenBefore
      const wasAttackedBefore = chessBefore.isAttacked(cell.square, oppColor);
      const wasDefendedBefore = chessBefore.isAttacked(cell.square, moverColor);
      const wasAlreadyHanging = wasAttackedBefore && !wasDefendedBefore;

      if (!wasAlreadyHanging && val > bestOtherVal) {
        bestOtherVal = val;
        bestOther = {
          piece: cell.type,
          square: cell.square,
          isMovedPiece: false,
        };
      }
    }
  }

  return bestOther;
}

export interface BrilliantCheckParams {
  ply: number;
  fenBefore: string;
  fenAfter: string;
  from: string;
  to: string;
  color: Side;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  winPercentAfter: number;
  winPercentLoss: number;
  baseClassification: MoveClassification;
}

/**
 * Detects genuine brilliant (`!!`) moves: a real non-pawn material sacrifice
 * that is best/near-best (`winPercentLoss <= 2.0`), maintains a strong or
 * equalizing position, and is either a forced mate sacrifice or made when
 * not already trivially crushing (+700 cp).
 */
export function detectBrilliantMove(params: BrilliantCheckParams): SacrificeInfo | null {
  const {
    ply,
    fenBefore,
    fenAfter,
    from,
    to,
    color,
    evalBefore,
    evalAfter,
    winPercentAfter,
    winPercentLoss,
    baseClassification,
  } = params;

  if (ply <= 6) return null;
  if (baseClassification !== 'best' && baseClassification !== 'excellent') return null;
  if (winPercentLoss > 2.0) return null;

  const moverWinAfter = getMoverWinPercent(winPercentAfter, color);
  if (moverWinAfter < 45) return null;

  const moverForcedMate = isForcedMateFor(evalAfter, color);
  const moverCpBefore = getMoverCp(evalBefore, color);

  // Don't award brilliant if already overwhelmingly winning (+700cp) unless it's a mating sacrifice
  if (!moverForcedMate && moverCpBefore >= 700) {
    return null;
  }

  return findEnPrisePiece(fenBefore, fenAfter, from, to, color);
}

export interface MoveReasonParams {
  fenBefore: string;
  fenAfter: string;
  from: string;
  to: string;
  san: string;
  color: Side;
  classification: MoveClassification;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  bestMoveSan: string;
  sacrificeInfo?: SacrificeInfo | null;
}

/**
 * Generates a concise, concrete 1-sentence Turkish tactical explanation for a move.
 * Returns `undefined` for routine good/book/best moves to avoid generic filler copy.
 */
export function generateMoveReason(params: MoveReasonParams): string | undefined {
  const {
    fenBefore,
    fenAfter,
    from,
    to,
    san,
    color,
    classification,
    evalBefore,
    evalAfter,
    bestMoveSan,
    sacrificeInfo,
  } = params;

  const oppColor = oppositeColor(color);
  const hadForcedMate = isForcedMateFor(evalBefore, color);
  const hasForcedMate = isForcedMateFor(evalAfter, color);
  const oppHadForcedMate = isForcedMateFor(evalBefore, oppColor);
  const oppHasForcedMate = isForcedMateFor(evalAfter, oppColor);

  // 1) Checkmate delivered
  if (san.endsWith('#')) {
    return 'Şah mat ile oyunu bitirdi.';
  }

  // 2) Brilliant sacrifice
  if (classification === 'brilliant') {
    const pieceCap = sacrificeInfo ? PIECE_NAME_TR_CAP[sacrificeInfo.piece] : 'Taş';
    if (hasForcedMate) {
      return `${pieceCap} fedasıyla zorunlu mat ağı kurdu.`;
    }
    return `${pieceCap} fedasıyla güçlü bir taktik üstünlük kurdu.`;
  }

  // 3) Allowed forced mate
  if (!oppHadForcedMate && oppHasForcedMate) {
    const mateIn = Math.abs(evalAfter.value);
    return `${mateIn} hamlede mata izin verdi.`;
  }

  // 4) Missed forced mate
  if (
    hadForcedMate &&
    !hasForcedMate &&
    (classification === 'inaccuracy' ||
      classification === 'mistake' ||
      classification === 'blunder')
  ) {
    const mateIn = Math.abs(evalBefore.value);
    return `${mateIn} hamlede matı kaçırdı.`;
  }

  // 5) Notable forced mate found (non-brilliant)
  if (!hadForcedMate && hasForcedMate && (classification === 'best' || classification === 'excellent')) {
    const mateIn = Math.abs(evalAfter.value);
    return `${mateIn} hamlede zorunlu mat yolunu buldu.`;
  }

  // 6) Errors: inaccuracy / mistake / blunder
  if (
    classification === 'inaccuracy' ||
    classification === 'mistake' ||
    classification === 'blunder'
  ) {
    const hanging = findEnPrisePiece(fenBefore, fenAfter, from, to, color);
    if (hanging) {
      const pieceName = PIECE_NAME_TR[hanging.piece];
      return `${hanging.square} karesindeki ${pieceName} savunmasız kaldı.`;
    }

    if (bestMoveSan && bestMoveSan.includes('x')) {
      return `En iyi hamle olan ${bestMoveSan} ile materyal kazanılabilirdi.`;
    }

    if (classification === 'blunder') {
      return bestMoveSan
        ? `Ağır taktik kayıp; bunun yerine ${bestMoveSan} oynanmalıydı.`
        : 'Ağır taktik kayba yol açtı.';
    }

    if (classification === 'mistake') {
      return bestMoveSan
        ? `Konumsal üstünlüğü bıraktı; ${bestMoveSan} daha güçlüydü.`
        : 'Belirgin konum kaybına yol açtı.';
    }

    return bestMoveSan
      ? `Konumsal avantajı zayıflattı; daha aktif olan ${bestMoveSan} tercih edilebilirdi.`
      : 'Konumsal avantajı zayıflattı.';
  }

  return undefined;
}
