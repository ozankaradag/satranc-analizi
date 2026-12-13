export type Side = 'w' | 'b';

export type AnalysisDepth = 12 | 15 | 18;

export type MoveClassification =
  | 'brilliant'
  | 'book'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface ClassificationMeta {
  key: MoveClassification;
  label: string;
  shortLabel: string;
  symbol: string;
  color: string;
  bgColor: string;
  description: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    key: 'brilliant',
    label: 'Parlak',
    shortLabel: 'Parlak',
    symbol: '!!',
    color: '#0891b2',
    bgColor: 'rgba(8, 145, 178, 0.14)',
    description: 'Fedayla güçlü taktik üstünlük veya mat kazandıran hamle',
  },
  book: {
    key: 'book',
    label: 'Kitap',
    shortLabel: 'Kitap',
    symbol: '📖',
    color: '#c49a6c',
    bgColor: 'rgba(196, 154, 108, 0.16)',
    description: 'Standart açılış teorisi hamlesi',
  },
  best: {
    key: 'best',
    label: 'En İyi',
    shortLabel: 'En İyi',
    symbol: '★',
    color: '#22c55e',
    bgColor: 'rgba(34, 197, 94, 0.16)',
    description: 'Motorun önerdiği en güçlü hamle',
  },
  excellent: {
    key: 'excellent',
    label: 'Mükemmel',
    shortLabel: 'Mükemmel',
    symbol: '!',
    color: '#4ade80',
    bgColor: 'rgba(74, 222, 128, 0.15)',
    description: 'En iyi hamleye çok yakın güçlü tercih',
  },
  good: {
    key: 'good',
    label: 'İyi',
    shortLabel: 'İyi',
    symbol: '✓',
    color: '#86efac',
    bgColor: 'rgba(134, 239, 172, 0.14)',
    description: 'Sağlam ve makul hamle',
  },
  inaccuracy: {
    key: 'inaccuracy',
    label: 'Küçük Hata',
    shortLabel: 'Şüpheli',
    symbol: '?!',
    color: '#facc15',
    bgColor: 'rgba(250, 204, 21, 0.16)',
    description: 'Küçük üstünlük kaybına yol açan hamle',
  },
  mistake: {
    key: 'mistake',
    label: 'Hata',
    shortLabel: 'Hata',
    symbol: '?',
    color: '#fb923c',
    bgColor: 'rgba(251, 146, 60, 0.18)',
    description: 'Belirgin konum veya taktik kaybı',
  },
  blunder: {
    key: 'blunder',
    label: 'Feci Hata',
    shortLabel: 'Feci',
    symbol: '??',
    color: '#ef4444',
    bgColor: 'rgba(239, 68, 68, 0.2)',
    description: 'Oyunun kaderini değiştiren ağır hata',
  },
};

export const CLASSIFICATION_ORDER: MoveClassification[] = [
  'brilliant',
  'book',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
];

/**
 * Engine evaluation normalized to White's perspective.
 * - type 'cp': centipawns (+100 = +1.00 for White, -100 = -1.00 for Black)
 * - type 'mate': moves to mate (+3 = White mates in 3, -2 = Black mates in 2)
 */
export interface EvalScore {
  type: 'cp' | 'mate';
  value: number;
}

export interface GameMeta {
  white: string;
  black: string;
  whiteElo?: string;
  blackElo?: string;
  result: string;
  event: string;
  site?: string;
  date: string;
  round?: string;
  opening?: string;
  eco?: string;
  timeControl?: string;
  termination?: string;
}

export interface ParsedPly {
  /** 1-based half-move index (1 = 1. e4, 2 = 1... e5, ...) */
  ply: number;
  /** Full move number (1, 1, 2, 2, ...) */
  moveNumber: number;
  color: Side;
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
  clock?: string;
  comment?: string;
}

export interface ParsedGame {
  meta: GameMeta;
  initialFen: string;
  plies: ParsedPly[];
  rawPgn: string;
}

export interface SampleGame {
  id: string;
  title: string;
  subtitle: string;
  pgn: string;
}

export interface EvaluatedPly extends ParsedPly {
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  /** 0..100 from White's perspective */
  winPercentBefore: number;
  /** 0..100 from White's perspective */
  winPercentAfter: number;
  /** 0..100 loss from the mover's perspective (>= 0) */
  winPercentLoss: number;
  /** Centipawn loss from the mover's perspective (>= 0) */
  cpLoss: number;
  classification: MoveClassification;
  /** 0..100 per-move accuracy score */
  accuracy: number;
  bestMoveUci: string;
  bestMoveSan: string;
  bestMoveFrom: string;
  bestMoveTo: string;
  pvUci: string[];
  pvSan: string[];
  depth: number;
  /** Concise 1-sentence Turkish tactical explanation */
  reason?: string;
  /** True when the move is a mistake or blunder suitable for puzzle training */
  isPuzzleMistake: boolean;
}

export type ClassificationCounts = Record<MoveClassification, number>;

export interface SideSummary {
  accuracy: number;
  avgCpLoss: number;
  counts: ClassificationCounts;
}

export interface GameAnalysis {
  meta: GameMeta;
  initialFen: string;
  initialEval: EvalScore;
  initialWinPercent: number;
  plies: EvaluatedPly[];
  white: SideSummary;
  black: SideSummary;
  depth: AnalysisDepth;
  durationMs: number;
}

export interface AnalysisProgress {
  phase: 'initializing' | 'analyzing' | 'complete' | 'aborted';
  currentPly: number;
  totalPlies: number;
  percent: number;
  latestPly?: EvaluatedPly;
  message: string;
}

export interface AnalysisOptions {
  depth: AnalysisDepth;
  onProgress?: (progress: AnalysisProgress) => void;
  signal?: AbortSignal;
}

export interface PositionEvaluation {
  score: EvalScore;
  bestMoveUci: string;
  pvUci: string[];
  depth: number;
}

export interface MultiPvLine {
  multipv: number;
  depth: number;
  score: EvalScore;
  pvUci: string[];
  pvSan: string[];
  bestMoveUci: string;
  bestMoveFrom: string;
  bestMoveTo: string;
}

export interface LiveMultiPvOptions {
  depth?: number;
  multiPv?: number;
  onUpdate?: (lines: MultiPvLine[]) => void;
  signal?: AbortSignal;
}

export type PuzzleSideFilter = 'all' | 'w' | 'b';

export type PuzzleAttemptResult = 'correct' | 'same_mistake' | 'wrong';
