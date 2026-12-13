import { Chess } from 'chess.js';
import { uciLineToSan } from './pgn.ts';
import type {
  EvalScore,
  LiveMultiPvOptions,
  MultiPvLine,
  PositionEvaluation,
} from './types.ts';

export const DEFAULT_STOCKFISH_WORKER_PATH = 'stockfish/stockfish-19-lite-single.js';

export interface ParsedUciInfo {
  multipv: number;
  depth: number;
  score?: EvalScore;
  isBound: boolean;
  pvUci: string[];
}

/**
 * Parses a single Stockfish UCI `info ...` output line.
 * Normalizes `score` to White's perspective using `sideToMove` ('w' | 'b').
 */
export function parseUciInfoLine(
  line: string,
  sideToMove: 'w' | 'b'
): ParsedUciInfo | null {
  if (!line.startsWith('info ')) return null;

  const depthMatch = line.match(/\bdepth\s+(\d+)\b/);
  if (!depthMatch) return null;
  const depth = Number.parseInt(depthMatch[1], 10);

  const multipvMatch = line.match(/\bmultipv\s+(\d+)\b/);
  const multipv = multipvMatch ? Number.parseInt(multipvMatch[1], 10) : 1;

  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)\b/);
  let score: EvalScore | undefined;
  const isBound = /\b(upperbound|lowerbound)\b/.test(line);

  if (scoreMatch) {
    const type = scoreMatch[1] as 'cp' | 'mate';
    const rawValue = Number.parseInt(scoreMatch[2], 10);
    const sign = sideToMove === 'b' ? -1 : 1;
    score = {
      type,
      value: rawValue === 0 ? 0 : rawValue * sign,
    };
  }

  const pvMatch = line.match(/\bpv\s+(.+)$/);
  const pvUci = pvMatch
    ? pvMatch[1]
        .trim()
        .split(/\s+/)
        .filter((tok) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(tok))
    : [];

  return {
    multipv,
    depth,
    score,
    isBound,
    pvUci,
  };
}

function resolveWorkerUrl(customUrl?: string): string {
  if (customUrl) return customUrl;
  const base =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${DEFAULT_STOCKFISH_WORKER_PATH}`;
}

type LineListener = (line: string) => void;

/**
 * Clean Web Worker wrapper for single-threaded Stockfish 19 Lite WASM.
 * Works in any standard browser without SharedArrayBuffer / COOP / COEP.
 * Supports both single-PV full-game evaluation and live streaming Multi-PV (Top 3).
 */
export class StockfishWorkerClient {
  private worker: Worker | null = null;
  private initialized = false;
  private currentMultiPv = 1;
  private activeSearchCancel: (() => void) | null = null;
  private listeners = new Set<LineListener>();
  private readonly workerUrl: string;

  constructor(workerUrl?: string) {
    this.workerUrl = resolveWorkerUrl(workerUrl);
  }

  async init(): Promise<void> {
    if (this.initialized && this.worker) return;

    if (typeof Worker === 'undefined') {
      throw new Error('Bu ortam Web Worker desteklemiyor.');
    }

    const worker = new Worker(this.workerUrl);
    this.worker = worker;

    worker.onmessage = (event: MessageEvent) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
      const lines = raw.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        for (const listener of this.listeners) {
          listener(trimmed);
        }
      }
    };

    worker.onerror = (err) => {
      console.error('[StockfishWorker] Worker hatası:', err);
    };

    await this.sendAndWait('uci', (line) => line === 'uciok', 20000);
    this.post('setoption name Hash value 16');
    this.post('setoption name MultiPV value 1');
    this.currentMultiPv = 1;
    await this.sendAndWait('isready', (line) => line === 'readyok', 15000);
    this.initialized = true;
  }

  async newGame(): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }
    this.cancelActiveSearch();
    this.post('ucinewgame');
    await this.sendAndWait('isready', (line) => line === 'readyok', 10000);
  }

  private async setMultiPv(value: number): Promise<void> {
    const clamped = Math.max(1, Math.min(5, Math.round(value)));
    if (this.currentMultiPv === clamped) return;
    this.post(`setoption name MultiPV value ${clamped}`);
    this.currentMultiPv = clamped;
    await this.sendAndWait('isready', (line) => line === 'readyok', 10000);
  }

  private cancelActiveSearch(): void {
    if (this.activeSearchCancel) {
      const cancel = this.activeSearchCancel;
      this.activeSearchCancel = null;
      cancel();
    }
  }

  async evaluatePosition(
    fen: string,
    depth: number,
    signal?: AbortSignal
  ): Promise<PositionEvaluation> {
    if (!this.initialized || !this.worker) {
      await this.init();
    }

    if (signal?.aborted) {
      throw new DOMException('Analiz iptal edildi.', 'AbortError');
    }

    this.cancelActiveSearch();
    await this.setMultiPv(1);

    if (signal?.aborted) {
      throw new DOMException('Analiz iptal edildi.', 'AbortError');
    }

    const sideToMove: 'w' | 'b' = fen.split(' ')[1] === 'b' ? 'b' : 'w';

    return new Promise<PositionEvaluation>((resolve, reject) => {
      let bestScore: EvalScore = { type: 'cp', value: 0 };
      let bestScoreDepth = -1;
      let hasExactScore = false;
      let bestPvUci: string[] = [];
      let reachedDepth = 0;
      let settled = false;

      const cleanup = () => {
        this.listeners.delete(onLine);
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        if (this.activeSearchCancel === onAbort) {
          this.activeSearchCancel = null;
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.post('stop');
        reject(new DOMException('Analiz iptal edildi.', 'AbortError'));
      };

      const onLine: LineListener = (line) => {
        if (settled) return;

        if (line.startsWith('info ')) {
          const parsed = parseUciInfoLine(line, sideToMove);
          if (!parsed || parsed.multipv !== 1) return;

          if (parsed.depth >= reachedDepth) {
            reachedDepth = parsed.depth;
          }

          if (parsed.score) {
            const shouldAccept =
              !parsed.isBound ||
              (!hasExactScore && parsed.depth >= bestScoreDepth);

            if (shouldAccept && parsed.depth >= bestScoreDepth) {
              bestScore = parsed.score;
              bestScoreDepth = parsed.depth;
              if (!parsed.isBound) {
                hasExactScore = true;
              }
              if (parsed.pvUci.length > 0) {
                bestPvUci = parsed.pvUci;
              }
            }
          } else if (parsed.pvUci.length > 0 && parsed.depth >= bestScoreDepth) {
            bestPvUci = parsed.pvUci;
          }
          return;
        }

        if (line.startsWith('bestmove ')) {
          settled = true;
          cleanup();
          const parts = line.split(/\s+/);
          const rawBest = parts[1] ?? '';
          const bestMoveUci = rawBest === '(none)' ? '' : rawBest;
          resolve({
            score: bestScore,
            bestMoveUci,
            pvUci: bestPvUci.length > 0 ? bestPvUci : bestMoveUci ? [bestMoveUci] : [],
            depth: reachedDepth || depth,
          });
        }
      };

      this.activeSearchCancel = onAbort;
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.listeners.add(onLine);

      this.post(`position fen ${fen}`);
      this.post(`go depth ${depth}`);
    });
  }

  /**
   * Streams live Multi-PV (default Top 3) variations for any board position (FEN).
   * Automatically cancels any previous live search if a new FEN arrives.
   * All scores are normalized to White's perspective, and `pvSan` is pre-converted.
   */
  async evaluateLiveMultiPv(
    fen: string,
    options: LiveMultiPvOptions = {}
  ): Promise<MultiPvLine[]> {
    const { depth = 15, multiPv = 3, onUpdate, signal } = options;

    if (signal?.aborted) {
      throw new DOMException('Canlı analiz iptal edildi.', 'AbortError');
    }

    // Terminal positions have no legal moves to search
    try {
      const chess = new Chess(fen);
      if (
        chess.isCheckmate() ||
        chess.isStalemate() ||
        chess.isInsufficientMaterial()
      ) {
        onUpdate?.([]);
        return [];
      }
    } catch {
      throw new Error('Geçersiz FEN konumu.');
    }

    if (!this.initialized || !this.worker) {
      await this.init();
    }

    if (signal?.aborted) {
      throw new DOMException('Canlı analiz iptal edildi.', 'AbortError');
    }

    // Stop any previous search cleanly before configuring MultiPV
    this.cancelActiveSearch();
    await this.sendAndWait('isready', (line) => line === 'readyok', 5000);
    await this.setMultiPv(multiPv);

    if (signal?.aborted) {
      throw new DOMException('Canlı analiz iptal edildi.', 'AbortError');
    }

    const sideToMove: 'w' | 'b' = fen.split(' ')[1] === 'b' ? 'b' : 'w';

    return new Promise<MultiPvLine[]>((resolve, reject) => {
      const linesByRank = new Map<number, MultiPvLine>();
      let settled = false;

      const getSortedLines = (): MultiPvLine[] =>
        Array.from(linesByRank.values()).sort((a, b) => a.multipv - b.multipv);

      const cleanup = () => {
        this.listeners.delete(onLine);
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        if (this.activeSearchCancel === onAbort) {
          this.activeSearchCancel = null;
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.post('stop');
        reject(new DOMException('Canlı analiz iptal edildi.', 'AbortError'));
      };

      const onLine: LineListener = (line) => {
        if (settled) return;

        if (line.startsWith('info ')) {
          const parsed = parseUciInfoLine(line, sideToMove);
          if (!parsed || !parsed.score || parsed.pvUci.length === 0) return;
          if (parsed.multipv < 1 || parsed.multipv > multiPv) return;

          // Ignore bound-only lines if we already have an entry at this depth
          const existing = linesByRank.get(parsed.multipv);
          if (parsed.isBound && existing && existing.depth >= parsed.depth) {
            return;
          }

          const bestMoveUci = parsed.pvUci[0] ?? '';
          const pvSan = uciLineToSan(fen, parsed.pvUci, 8);

          linesByRank.set(parsed.multipv, {
            multipv: parsed.multipv,
            depth: parsed.depth,
            score: parsed.score,
            pvUci: parsed.pvUci,
            pvSan,
            bestMoveUci,
            bestMoveFrom: bestMoveUci.length >= 4 ? bestMoveUci.slice(0, 2) : '',
            bestMoveTo: bestMoveUci.length >= 4 ? bestMoveUci.slice(2, 4) : '',
          });

          onUpdate?.(getSortedLines());
          return;
        }

        if (line.startsWith('bestmove ')) {
          settled = true;
          cleanup();
          const finalLines = getSortedLines();
          onUpdate?.(finalLines);
          resolve(finalLines);
        }
      };

      this.activeSearchCancel = onAbort;
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.listeners.add(onLine);

      this.post(`position fen ${fen}`);
      this.post(`go depth ${depth}`);
    });
  }

  stop(): void {
    this.cancelActiveSearch();
    this.post('stop');
  }

  terminate(): void {
    this.cancelActiveSearch();
    if (this.worker) {
      try {
        this.post('quit');
      } catch {
        // Ignore post errors during teardown
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.listeners.clear();
    this.initialized = false;
    this.currentMultiPv = 1;
  }

  private post(command: string): void {
    this.worker?.postMessage(command);
  }

  private sendAndWait(
    command: string,
    predicate: (line: string) => boolean,
    timeoutMs: number
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.listeners.delete(onLine);
        reject(new Error(`Stockfish komut zaman aşımı: "${command}"`));
      }, timeoutMs);

      const onLine: LineListener = (line) => {
        if (done) return;
        if (predicate(line)) {
          done = true;
          clearTimeout(timer);
          this.listeners.delete(onLine);
          resolve();
        }
      };

      this.listeners.add(onLine);
      this.post(command);
    });
  }
}
