import type {
  ClassificationCounts,
  EvalScore,
  EvaluatedPly,
  MoveClassification,
  Side,
  SideSummary,
} from './types.ts';

/**
 * Converts a White-perspective EvalScore to White's winning probability (0..100)
 * using the Lichess Win% sigmoid formula.
 */
export function evalToWinPercent(score: EvalScore): number {
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }
  const cp = Math.max(-10000, Math.min(10000, score.value));
  const raw = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  return Math.max(0, Math.min(100, raw));
}

/**
 * Converts EvalScore to capped centipawns (White perspective) for ACPL computation.
 */
export function scoreToCappedCp(score: EvalScore, cap = 1000): number {
  if (score.type === 'mate') {
    if (score.value > 0) return cap;
    if (score.value < 0) return -cap;
    return 0;
  }
  return Math.max(-cap, Math.min(cap, score.value));
}

/**
 * Computes centipawn loss from the moving player's perspective (>= 0).
 */
export function computeCpLoss(
  evalBefore: EvalScore,
  evalAfter: EvalScore,
  color: Side
): number {
  const before = scoreToCappedCp(evalBefore);
  const after = scoreToCappedCp(evalAfter);
  const delta = color === 'w' ? before - after : after - before;
  return Math.max(0, Math.round(delta));
}

/**
 * Computes Win% loss from the moving player's perspective (0..100).
 */
export function computeWinPercentLoss(
  winPercentBefore: number,
  winPercentAfter: number,
  color: Side
): number {
  const delta =
    color === 'w'
      ? winPercentBefore - winPercentAfter
      : winPercentAfter - winPercentBefore;
  return Math.max(0, Math.min(100, delta));
}

/**
 * Computes per-move accuracy (0..100) from Win% loss using the Lichess formula.
 */
export function computeMoveAccuracy(winPercentLoss: number): number {
  const clampedLoss = Math.max(0, Math.min(100, winPercentLoss));
  const raw = 103.1668 * Math.exp(-0.04354 * clampedLoss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

export interface ClassifyMoveParams {
  ply: number;
  playedUci: string;
  bestMoveUci: string;
  winPercentLoss: number;
  cpLoss: number;
  isStandardStart: boolean;
}

/**
 * Classifies a move into one of 7 categories based on Win% loss, cp loss, and engine best move.
 */
export function classifyMove(params: ClassifyMoveParams): MoveClassification {
  const { ply, playedUci, bestMoveUci, winPercentLoss, cpLoss, isStandardStart } = params;

  // Early opening moves with negligible loss count as book theory
  if (isStandardStart && ply <= 6 && winPercentLoss <= 2.5 && cpLoss <= 35) {
    return 'book';
  }

  // Exact engine top choice or virtually zero loss
  if ((bestMoveUci && playedUci === bestMoveUci) || (winPercentLoss <= 0.5 && cpLoss <= 10)) {
    return 'best';
  }

  if (winPercentLoss <= 2.5 && cpLoss <= 40) {
    return 'excellent';
  }

  if (winPercentLoss <= 6.0) {
    return 'good';
  }

  if (winPercentLoss <= 12.0) {
    return 'inaccuracy';
  }

  if (winPercentLoss <= 22.0) {
    return 'mistake';
  }

  return 'blunder';
}

export function createEmptyClassificationCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    book: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };
}

/**
 * Computes aggregate accuracy, ACPL, and classification counts for one side.
 */
export function computeSideSummary(plies: EvaluatedPly[], color: Side): SideSummary {
  const sidePlies = plies.filter((p) => p.color === color);
  const counts = createEmptyClassificationCounts();

  if (sidePlies.length === 0) {
    return { accuracy: 0, avgCpLoss: 0, counts };
  }

  let accSum = 0;
  let cpLossSum = 0;
  for (const p of sidePlies) {
    counts[p.classification] += 1;
    accSum += p.accuracy;
    cpLossSum += p.cpLoss;
  }

  return {
    accuracy: Math.round((accSum / sidePlies.length) * 10) / 10,
    avgCpLoss: Math.round(cpLossSum / sidePlies.length),
    counts,
  };
}

/**
 * Formats a White-perspective EvalScore for UI display (e.g. "+1.4", "-0.3", "M3", "-M2").
 */
export function formatEvalScore(score: EvalScore): string {
  if (score.type === 'mate') {
    if (score.value === 0) return '#';
    return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const roundedTenths = Math.round(score.value / 10) / 10;
  if (Math.abs(roundedTenths) < 0.05) return '0.0';
  return `${roundedTenths > 0 ? '+' : ''}${roundedTenths.toFixed(1)}`;
}
