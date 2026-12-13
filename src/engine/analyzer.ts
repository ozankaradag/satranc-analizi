import { Chess } from 'chess.js';
import {
  classifyMove,
  computeCpLoss,
  computeMoveAccuracy,
  computeSideSummary,
  computeWinPercentLoss,
  evalToWinPercent,
} from './math.ts';
import { DEFAULT_START_FEN, uciLineToSan, uciMoveToSan } from './pgn.ts';
import { StockfishWorkerClient } from './stockfishWorker.ts';
import { detectBrilliantMove, generateMoveReason } from './tactics.ts';
import type {
  AnalysisOptions,
  EvaluatedPly,
  GameAnalysis,
  ParsedGame,
  PositionEvaluation,
} from './types.ts';

export interface PositionEvaluator {
  init(): Promise<void>;
  newGame(): Promise<void>;
  evaluatePosition(
    fen: string,
    depth: number,
    signal?: AbortSignal
  ): Promise<PositionEvaluation>;
  terminate(): void;
}

function evaluateTerminalPosition(fen: string, depth: number): PositionEvaluation | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    // If it's Black's turn and checkmate, White delivered mate (+1); otherwise Black delivered mate (-1)
    const whiteWon = chess.turn() === 'b';
    return {
      score: { type: 'mate', value: whiteWon ? 1 : -1 },
      bestMoveUci: '',
      pvUci: [],
      depth,
    };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) {
    return {
      score: { type: 'cp', value: 0 },
      bestMoveUci: '',
      pvUci: [],
      depth,
    };
  }
  return null;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Analiz iptal edildi.', 'AbortError');
  }
}

/**
 * Runs a full sequential Stockfish analysis over every ply of a parsed game.
 * Uses N+1 position evaluations (initial position + after each ply) to minimize compute time.
 */
export async function analyzeGame(
  game: ParsedGame,
  options: AnalysisOptions,
  customEvaluator?: PositionEvaluator
): Promise<GameAnalysis> {
  const { depth, onProgress, signal } = options;
  const totalPlies = game.plies.length;
  const startedAt = performance.now();

  const evaluator = customEvaluator ?? new StockfishWorkerClient();
  const shouldTerminate = !customEvaluator;

  const isStandardStart =
    game.initialFen.split(' ').slice(0, 4).join(' ') ===
    DEFAULT_START_FEN.split(' ').slice(0, 4).join(' ');

  try {
    throwIfAborted(signal);

    onProgress?.({
      phase: 'initializing',
      currentPly: 0,
      totalPlies,
      percent: 0,
      message: 'Stockfish WASM motoru başlatılıyor...',
    });

    await evaluator.init();
    throwIfAborted(signal);
    await evaluator.newGame();
    throwIfAborted(signal);

    onProgress?.({
      phase: 'analyzing',
      currentPly: 0,
      totalPlies,
      percent: 2,
      message: `Başlangıç konumu analiz ediliyor (derinlik ${depth})...`,
    });

    const evalPos = async (fen: string): Promise<PositionEvaluation> => {
      const terminal = evaluateTerminalPosition(fen, depth);
      if (terminal) return terminal;
      return evaluator.evaluatePosition(fen, depth, signal);
    };

    const initialPosEval = await evalPos(game.initialFen);
    throwIfAborted(signal);

    let prevEval = initialPosEval;
    const evaluatedPlies: EvaluatedPly[] = [];

    for (let i = 0; i < totalPlies; i++) {
      throwIfAborted(signal);
      const ply = game.plies[i];

      const nextEval = await evalPos(ply.fenAfter);
      throwIfAborted(signal);

      const evalBefore = prevEval.score;
      const evalAfter = nextEval.score;
      const winPercentBefore = evalToWinPercent(evalBefore);
      const winPercentAfter = evalToWinPercent(evalAfter);
      const winPercentLoss = computeWinPercentLoss(
        winPercentBefore,
        winPercentAfter,
        ply.color
      );
      const cpLoss = computeCpLoss(evalBefore, evalAfter, ply.color);
      const accuracy = computeMoveAccuracy(winPercentLoss);

      const bestMoveUci = prevEval.bestMoveUci || prevEval.pvUci[0] || '';
      const bestMoveFrom = bestMoveUci.length >= 4 ? bestMoveUci.slice(0, 2) : '';
      const bestMoveTo = bestMoveUci.length >= 4 ? bestMoveUci.slice(2, 4) : '';
      const bestMoveSan = bestMoveUci ? uciMoveToSan(ply.fenBefore, bestMoveUci) : '';

      const pvUci = prevEval.pvUci.length > 0 ? prevEval.pvUci : bestMoveUci ? [bestMoveUci] : [];
      const pvSan = uciLineToSan(ply.fenBefore, pvUci, 8);

      const baseClassification = classifyMove({
        ply: ply.ply,
        playedUci: ply.uci,
        bestMoveUci,
        winPercentLoss,
        cpLoss,
        isStandardStart,
      });

      const sacrificeInfo = detectBrilliantMove({
        ply: ply.ply,
        fenBefore: ply.fenBefore,
        fenAfter: ply.fenAfter,
        from: ply.from,
        to: ply.to,
        color: ply.color,
        evalBefore,
        evalAfter,
        winPercentAfter,
        winPercentLoss,
        baseClassification,
      });

      const classification = sacrificeInfo ? 'brilliant' : baseClassification;
      const reason = generateMoveReason({
        fenBefore: ply.fenBefore,
        fenAfter: ply.fenAfter,
        from: ply.from,
        to: ply.to,
        san: ply.san,
        color: ply.color,
        classification,
        evalBefore,
        evalAfter,
        bestMoveSan,
        sacrificeInfo,
      });
      const isPuzzleMistake =
        classification === 'mistake' || classification === 'blunder';

      const evaluated: EvaluatedPly = {
        ...ply,
        evalBefore,
        evalAfter,
        winPercentBefore,
        winPercentAfter,
        winPercentLoss,
        cpLoss,
        classification,
        accuracy,
        bestMoveUci,
        bestMoveSan,
        bestMoveFrom,
        bestMoveTo,
        pvUci,
        pvSan,
        depth: prevEval.depth,
        reason,
        isPuzzleMistake,
      };

      evaluatedPlies.push(evaluated);
      prevEval = nextEval;

      const currentPly = i + 1;
      const percent = Math.min(99, Math.round((currentPly / totalPlies) * 100));
      onProgress?.({
        phase: 'analyzing',
        currentPly,
        totalPlies,
        percent,
        latestPly: evaluated,
        message: `Hamle ${currentPly}/${totalPlies} analiz edildi (${ply.moveNumber}.${ply.color === 'b' ? '..' : ''} ${ply.san})`,
      });
    }

    const white = computeSideSummary(evaluatedPlies, 'w');
    const black = computeSideSummary(evaluatedPlies, 'b');
    const durationMs = Math.round(performance.now() - startedAt);

    onProgress?.({
      phase: 'complete',
      currentPly: totalPlies,
      totalPlies,
      percent: 100,
      message: 'Analiz tamamlandı.',
    });

    return {
      meta: game.meta,
      initialFen: game.initialFen,
      initialEval: initialPosEval.score,
      initialWinPercent: evalToWinPercent(initialPosEval.score),
      plies: evaluatedPlies,
      white,
      black,
      depth,
      durationMs,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      onProgress?.({
        phase: 'aborted',
        currentPly: 0,
        totalPlies,
        percent: 0,
        message: 'Analiz iptal edildi.',
      });
    }
    throw err;
  } finally {
    if (shouldTerminate) {
      evaluator.terminate();
    }
  }
}
