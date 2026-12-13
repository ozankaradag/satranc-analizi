import { computeWinPercentLoss, evalToWinPercent } from './math.ts';
import type {
  EvalScore,
  EvaluatedPly,
  GameAnalysis,
  PuzzleAttemptResult,
  PuzzleSideFilter,
} from './types.ts';

/**
 * Extracts all `mistake` and `blunder` plies from an analyzed game for puzzle training.
 */
export function getPuzzleMistakes(
  analysis: GameAnalysis,
  sideFilter: PuzzleSideFilter = 'all'
): EvaluatedPly[] {
  return analysis.plies.filter((ply) => {
    const isMistake =
      ply.classification === 'mistake' || ply.classification === 'blunder';
    if (!isMistake || !ply.bestMoveUci) return false;
    if (sideFilter !== 'all' && ply.color !== sideFilter) return false;
    return true;
  });
}

/**
 * Evaluates a user's puzzle attempt (UCI move) against the engine's best move.
 * If `attemptEval` (White perspective) is supplied, accepts equally strong alternatives
 * with <= 3.0% Win% loss.
 */
export function evaluatePuzzleAttempt(
  ply: EvaluatedPly,
  attemptUci: string,
  attemptEval?: EvalScore
): PuzzleAttemptResult {
  const normalizedAttempt = attemptUci.trim().toLowerCase();
  const normalizedBest = ply.bestMoveUci.trim().toLowerCase();
  const normalizedPlayed = ply.uci.trim().toLowerCase();

  if (normalizedBest && normalizedAttempt === normalizedBest) {
    return 'correct';
  }

  if (normalizedAttempt === normalizedPlayed) {
    return 'same_mistake';
  }

  if (attemptEval) {
    const winAfterAttempt = evalToWinPercent(attemptEval);
    const loss = computeWinPercentLoss(
      ply.winPercentBefore,
      winAfterAttempt,
      ply.color
    );
    if (loss <= 3.0) {
      return 'correct';
    }
  }

  return 'wrong';
}
