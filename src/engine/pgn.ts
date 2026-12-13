import { Chess } from 'chess.js';
import type { GameMeta, ParsedGame, ParsedPly, SampleGame } from './types.ts';

export const DEFAULT_START_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const SAMPLE_GAMES: SampleGame[] = [
  {
    id: 'opera-game',
    title: 'Opera Oyunu (1858)',
    subtitle: 'Paul Morphy vs. Duke Karl & Count Isouard',
    pgn: `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[Round "?"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[ECO "C41"]
[Opening "Philidor Defense"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  {
    id: 'kasparov-immortal',
    title: "Kasparov'un Ölümsüzü (1999)",
    subtitle: 'Garry Kasparov vs. Veselin Topalov — Wijk aan Zee',
    pgn: `[Event "Hoogovens Group A"]
[Site "Wijk aan Zee NED"]
[Date "1999.01.20"]
[Round "4"]
[White "Garry Kasparov"]
[Black "Veselin Topalov"]
[Result "1-0"]
[WhiteElo "2812"]
[BlackElo "2700"]
[ECO "B07"]
[Opening "Pirc Defense"]

1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7
8. Bh6 Bxh6 9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O
14. Nb3 exd4 15. Rxd4 c5 16. Rd1 Nb6 17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5
20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5 23. exd5 Qd6 24. Rxd4 cxd4 25. Re7+ Kb6
26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5 29. Ra7 Bb7 30. Rxb7 Qc4 31. Qxf6 Kxa3
32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2 35. Qb2+ Kd1 36. Bf1 Rd2 37. Rd7 Rxd7
38. Bxc4 bxc4 39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1 42. f4 f5 43. Kc1 Rd2
44. Qa7 1-0`,
  },
];

function extractHeader(headers: Record<string, string | undefined>, key: string): string | undefined {
  const val = headers[key];
  if (!val) return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed === '?' || trimmed === '????.??.??') return undefined;
  return trimmed;
}

function parseClockAndComment(rawComment?: string): { clock?: string; comment?: string } {
  if (!rawComment) return {};
  const clkMatch = rawComment.match(/\[%clk\s+([^\]]+)\]/i);
  const clock = clkMatch ? clkMatch[1].trim() : undefined;
  const cleaned = rawComment
    .replace(/\[%[a-zA-Z0-9_]+\s+[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    clock,
    comment: cleaned || undefined,
  };
}

/**
 * Normalizes messy PGN exports from Lichess, Chess.com, or copy-pasted text:
 * - Strips UTF-8 BOM & normalizes line endings
 * - Removes empty/trailing whitespace
 * - Handles bare move lists without headers
 */
function normalizePgnInput(rawPgn: string): string {
  return rawPgn
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

/**
 * Parses a PGN string into structured metadata, initial FEN, and per-ply states.
 * Supports Lichess & Chess.com PGN exports (clocks, eval annotations, comments, headers).
 */
export function parsePgn(rawPgn: string): ParsedGame {
  const normalized = normalizePgnInput(rawPgn);
  if (!normalized) {
    throw new Error('PGN metni boş. Lütfen geçerli bir PGN yapıştırın veya dosya yükleyin.');
  }

  const chess = new Chess();
  try {
    chess.loadPgn(normalized, { strict: false });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`PGN okunamadı: ${detail}`);
  }

  const verboseHistory = chess.history({ verbose: true });
  if (verboseHistory.length === 0) {
    throw new Error('PGN içinde geçerli hamle bulunamadı.');
  }

  const rawHeaders = chess.getHeaders();
  const initialFen = rawHeaders.FEN?.trim() || DEFAULT_START_FEN;

  // Map FEN -> comment from chess.js getComments()
  const commentsByFen = new Map<string, string>();
  for (const entry of chess.getComments()) {
    commentsByFen.set(entry.fen, entry.comment);
  }

  const meta: GameMeta = {
    white: extractHeader(rawHeaders, 'White') ?? 'Beyaz',
    black: extractHeader(rawHeaders, 'Black') ?? 'Siyah',
    whiteElo: extractHeader(rawHeaders, 'WhiteElo'),
    blackElo: extractHeader(rawHeaders, 'BlackElo'),
    result: rawHeaders.Result?.trim() || '*',
    event: extractHeader(rawHeaders, 'Event') ?? 'Serbest Oyun',
    site: extractHeader(rawHeaders, 'Site'),
    date: extractHeader(rawHeaders, 'Date') ?? '',
    round: extractHeader(rawHeaders, 'Round'),
    opening:
      extractHeader(rawHeaders, 'Opening') ??
      extractHeader(rawHeaders, 'ECOUrl')?.split('/').pop()?.replace(/-/g, ' '),
    eco: extractHeader(rawHeaders, 'ECO'),
    timeControl: extractHeader(rawHeaders, 'TimeControl'),
    termination: extractHeader(rawHeaders, 'Termination'),
  };

  // Replay from initialFen to guarantee exact fenBefore/fenAfter and move numbers
  const replay = new Chess(initialFen);
  const plies: ParsedPly[] = [];

  for (let i = 0; i < verboseHistory.length; i++) {
    const move = verboseHistory[i];
    const fenBefore = replay.fen();
    const fullMoveNumber = replay.moveNumber();
    const applied = replay.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
    const fenAfter = replay.fen();
    const uci = `${applied.from}${applied.to}${applied.promotion ?? ''}`;
    const rawComment = commentsByFen.get(fenAfter);
    const { clock, comment } = parseClockAndComment(rawComment);

    plies.push({
      ply: i + 1,
      moveNumber: fullMoveNumber,
      color: applied.color,
      san: applied.san,
      uci,
      from: applied.from,
      to: applied.to,
      promotion: applied.promotion,
      fenBefore,
      fenAfter,
      clock,
      comment,
    });
  }

  return {
    meta,
    initialFen,
    plies,
    rawPgn: normalized,
  };
}

/**
 * Converts a sequence of UCI moves (e.g. from Stockfish PV) into SAN moves starting at `fen`.
 */
export function uciLineToSan(fen: string, uciMoves: string[], maxMoves = 8): string[] {
  const chess = new Chess(fen);
  const sanMoves: string[] = [];
  const limit = Math.min(uciMoves.length, maxMoves);

  for (let i = 0; i < limit; i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length >= 5 ? uci[4] : undefined;
    try {
      const moved = chess.move({ from, to, promotion });
      if (!moved) break;
      sanMoves.push(moved.san);
    } catch {
      break;
    }
  }
  return sanMoves;
}

/**
 * Converts a single UCI move at `fen` into its SAN representation.
 */
export function uciMoveToSan(fen: string, uciMove: string): string {
  if (!uciMove || uciMove.length < 4) return uciMove;
  const line = uciLineToSan(fen, [uciMove], 1);
  return line[0] ?? uciMove;
}
