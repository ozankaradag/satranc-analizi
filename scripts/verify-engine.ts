import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  classifyMove,
  computeCpLoss,
  computeMoveAccuracy,
  computeWinPercentLoss,
  evalToWinPercent,
  formatEvalScore,
} from '../src/engine/math.ts';
import { parsePgn, SAMPLE_GAMES, uciLineToSan, uciMoveToSan } from '../src/engine/pgn.ts';
import { parseUciInfoLine } from '../src/engine/stockfishWorker.ts';
import { detectBrilliantMove, generateMoveReason } from '../src/engine/tactics.ts';
import { evaluatePuzzleAttempt, getPuzzleMistakes } from '../src/engine/puzzle.ts';
import { analyzeGame, type PositionEvaluator } from '../src/engine/analyzer.ts';
import type { AnalysisProgress, EvaluatedPly, PositionEvaluation } from '../src/engine/types.ts';

async function main() {
  console.log('1) Testing SAMPLE_GAMES parsing...');
  const opera = parsePgn(SAMPLE_GAMES[0].pgn);
  assert.equal(opera.meta.white, 'Paul Morphy');
  assert.equal(opera.meta.result, '1-0');
  assert.equal(opera.meta.eco, 'C41');
  assert.equal(opera.plies.length, 33, 'Opera Game should have 33 plies');
  assert.equal(opera.plies[0].san, 'e4');
  assert.equal(opera.plies[0].uci, 'e2e4');
  assert.equal(opera.plies[32].san, 'Rd8#');
  assert.equal(opera.plies[32].from, 'd1');
  assert.equal(opera.plies[32].to, 'd8');

  const kasparov = parsePgn(SAMPLE_GAMES[1].pgn);
  assert.equal(kasparov.meta.white, 'Garry Kasparov');
  assert.equal(kasparov.meta.black, 'Veselin Topalov');
  assert.equal(kasparov.plies.length, 87, 'Kasparov Immortal should have 87 plies');
  console.log('   OK: Opera Game (33 plies) & Kasparov Immortal (87 plies) parsed.');

  console.log('2) Testing Lichess/Chess.com PGN with clocks & comments...');
  const messyPgn = `\uFEFF[Event "Rated Blitz game"]
[Site "https://lichess.org/abcd1234"]
[Date "2026.03.10"]
[White "Ozan"]
[Black "Rakip"]
[Result "1-0"]
[WhiteElo "1650"]
[BlackElo "1640"]
[ECO "C50"]
[Opening "Italian Game"]
[TimeControl "180+2"]

1. e4 { [%clk 0:03:00] [%eval 0.18] } 1... e5 { [%clk 0:03:00] }
2. Nf3 { [%clk 0:02:59] İyi gelişim } 2... Nc6 { [%clk 0:02:58] }
3. Bc4 { [%clk 0:02:57] } 3... Bc5 { [%clk 0:02:56] } 1-0`;

  const parsedMessy = parsePgn(messyPgn);
  assert.equal(parsedMessy.plies.length, 6);
  assert.equal(parsedMessy.plies[0].clock, '0:03:00');
  assert.equal(parsedMessy.plies[0].comment, undefined);
  assert.equal(parsedMessy.plies[2].clock, '0:02:59');
  assert.equal(parsedMessy.plies[2].comment, 'İyi gelişim');
  assert.equal(parsedMessy.meta.opening, 'Italian Game');
  assert.equal(parsedMessy.meta.timeControl, '180+2');

  // Empty PGN should throw
  assert.throws(() => parsePgn('   '), /boş/i);
  console.log('   OK: Clocks, comments, BOM, and error handling verified.');

  console.log('3) Testing UCI <-> SAN helpers...');
  assert.equal(uciMoveToSan(opera.initialFen, 'e2e4'), 'e4');
  assert.deepEqual(uciLineToSan(opera.initialFen, ['e2e4', 'e7e5', 'g1f3']), [
    'e4',
    'e5',
    'Nf3',
  ]);
  console.log('   OK: UCI->SAN verified.');

  console.log('4) Testing Win%, CP Loss, Accuracy & Classification math...');
  assert.equal(Math.round(evalToWinPercent({ type: 'cp', value: 0 })), 50);
  assert.equal(evalToWinPercent({ type: 'mate', value: 3 }), 100);
  assert.equal(evalToWinPercent({ type: 'mate', value: -2 }), 0);
  assert.ok(evalToWinPercent({ type: 'cp', value: 300 }) > 70);
  assert.ok(evalToWinPercent({ type: 'cp', value: -300 }) < 30);

  assert.equal(
    computeCpLoss({ type: 'cp', value: 120 }, { type: 'cp', value: 20 }, 'w'),
    100
  );
  assert.equal(
    computeCpLoss({ type: 'cp', value: -120 }, { type: 'cp', value: -20 }, 'b'),
    100
  );
  assert.equal(
    computeCpLoss({ type: 'cp', value: 20 }, { type: 'cp', value: 100 }, 'w'),
    0
  );

  assert.equal(computeWinPercentLoss(60, 45, 'w'), 15);
  assert.equal(computeWinPercentLoss(40, 55, 'b'), 15);
  assert.equal(computeWinPercentLoss(50, 60, 'w'), 0);

  assert.ok(computeMoveAccuracy(0) >= 99.9);
  assert.ok(computeMoveAccuracy(25) < 40);

  assert.equal(
    classifyMove({
      ply: 2,
      playedUci: 'e7e5',
      bestMoveUci: 'c7c5',
      winPercentLoss: 1.0,
      cpLoss: 15,
      isStandardStart: true,
    }),
    'book'
  );
  assert.equal(
    classifyMove({
      ply: 15,
      playedUci: 'd1d8',
      bestMoveUci: 'd1d8',
      winPercentLoss: 0,
      cpLoss: 0,
      isStandardStart: true,
    }),
    'best'
  );
  assert.equal(
    classifyMove({
      ply: 15,
      playedUci: 'a2a3',
      bestMoveUci: 'd1d8',
      winPercentLoss: 28,
      cpLoss: 450,
      isStandardStart: true,
    }),
    'blunder'
  );

  assert.equal(formatEvalScore({ type: 'cp', value: 145 }), '+1.5');
  assert.equal(formatEvalScore({ type: 'cp', value: -32 }), '-0.3');
  assert.equal(formatEvalScore({ type: 'cp', value: 2 }), '0.0');
  assert.equal(formatEvalScore({ type: 'mate', value: 3 }), 'M3');
  assert.equal(formatEvalScore({ type: 'mate', value: -2 }), '-M2');
  console.log('   OK: Math & classification verified.');

  console.log('5) Testing analyzeGame pipeline with mock evaluator...');
  let evalCalls = 0;
  const mockEvaluator: PositionEvaluator = {
    async init() {},
    async newGame() {},
    async evaluatePosition(_fen, depth): Promise<PositionEvaluation> {
      evalCalls += 1;
      return {
        score: { type: 'cp', value: 30 },
        bestMoveUci: 'e2e4',
        pvUci: ['e2e4', 'e7e5'],
        depth,
      };
    },
    terminate() {},
  };

  const progressEvents: AnalysisProgress[] = [];
  const analysis = await analyzeGame(
    opera,
    {
      depth: 12,
      onProgress: (p) => progressEvents.push(p),
    },
    mockEvaluator
  );

  assert.equal(analysis.plies.length, 33);
  // 33 plies -> 34 positions total, minus 1 terminal checkmate position (Rd8#) = 33 engine calls
  assert.equal(evalCalls, 33, `Expected 33 engine calls (terminal checkmate skipped), got ${evalCalls}`);
  assert.equal(analysis.plies[32].evalAfter.type, 'mate');
  assert.equal(analysis.plies[32].evalAfter.value, 1);
  assert.equal(analysis.plies[32].winPercentAfter, 100);
  assert.ok(analysis.white.accuracy > 0 && analysis.white.accuracy <= 100);
  assert.ok(analysis.black.accuracy > 0 && analysis.black.accuracy <= 100);
  assert.equal(progressEvents[progressEvents.length - 1].phase, 'complete');
  console.log(
    `   OK: Pipeline verified (White acc=${analysis.white.accuracy}%, Black acc=${analysis.black.accuracy}%).`
  );

  console.log('6) Testing UCI info line parser (including MultiPV)...');
  const whiteInfo = parseUciInfoLine(
    'info depth 15 seldepth 22 multipv 1 score cp 42 nodes 12345 pv e2e4 e7e5 g1f3',
    'w'
  );
  assert.ok(whiteInfo);
  assert.equal(whiteInfo.multipv, 1);
  assert.equal(whiteInfo.depth, 15);
  assert.deepEqual(whiteInfo.score, { type: 'cp', value: 42 });
  assert.equal(whiteInfo.isBound, false);
  assert.deepEqual(whiteInfo.pvUci, ['e2e4', 'e7e5', 'g1f3']);

  const multiPv2 = parseUciInfoLine(
    'info depth 14 seldepth 19 multipv 2 score cp -15 pv d2d4 d7d5',
    'w'
  );
  assert.ok(multiPv2);
  assert.equal(multiPv2.multipv, 2);
  assert.deepEqual(multiPv2.score, { type: 'cp', value: -15 });
  assert.deepEqual(multiPv2.pvUci, ['d2d4', 'd7d5']);

  const blackMateInfo = parseUciInfoLine(
    'info depth 12 multipv 3 score mate 2 pv d8h4 g2g3 h4e4',
    'b'
  );
  assert.ok(blackMateInfo);
  assert.equal(blackMateInfo.multipv, 3);
  assert.deepEqual(blackMateInfo.score, { type: 'mate', value: -2 });
  console.log('   OK: UCI parser, MultiPV rank & side-to-move sign normalization verified.');

  console.log('6b) Testing Brilliant (!!) detection & Turkish Tactical Reason Engine...');
  // Opera Game ply 19 = 10. Nxb5 (knight sacrifice on b5)
  const nxb5 = opera.plies[18];
  assert.equal(nxb5.san, 'Nxb5');
  const nxb5Brilliant = detectBrilliantMove({
    ply: nxb5.ply,
    fenBefore: nxb5.fenBefore,
    fenAfter: nxb5.fenAfter,
    from: nxb5.from,
    to: nxb5.to,
    color: nxb5.color,
    evalBefore: { type: 'cp', value: 180 },
    evalAfter: { type: 'cp', value: 220 },
    winPercentAfter: 69,
    winPercentLoss: 0,
    baseClassification: 'best',
  });
  assert.ok(nxb5Brilliant, 'Opera Game 10. Nxb5 should be detected as brilliant');
  assert.equal(nxb5Brilliant.piece, 'n');

  // Opera Game ply 31 = 16. Qb8+ (queen sacrifice forcing Rd8#)
  const qb8 = opera.plies[30];
  assert.equal(qb8.san, 'Qb8+');
  const qb8Brilliant = detectBrilliantMove({
    ply: qb8.ply,
    fenBefore: qb8.fenBefore,
    fenAfter: qb8.fenAfter,
    from: qb8.from,
    to: qb8.to,
    color: qb8.color,
    evalBefore: { type: 'mate', value: 2 },
    evalAfter: { type: 'mate', value: 1 },
    winPercentAfter: 100,
    winPercentLoss: 0,
    baseClassification: 'best',
  });
  assert.ok(qb8Brilliant, 'Opera Game 16. Qb8+ should be detected as brilliant');
  assert.equal(qb8Brilliant.piece, 'q');

  const qb8Reason = generateMoveReason({
    fenBefore: qb8.fenBefore,
    fenAfter: qb8.fenAfter,
    from: qb8.from,
    to: qb8.to,
    san: qb8.san,
    color: qb8.color,
    classification: 'brilliant',
    evalBefore: { type: 'mate', value: 2 },
    evalAfter: { type: 'mate', value: 1 },
    bestMoveSan: 'Qb8+',
    sacrificeInfo: qb8Brilliant,
  });
  assert.equal(qb8Reason, 'Vezir fedasıyla zorunlu mat ağı kurdu.');

  // Kasparov Immortal ply 47 = 24. Rxd4 (rook sacrifice on d4)
  const rxd4 = kasparov.plies[46];
  assert.equal(rxd4.san, 'Rxd4');
  const rxd4Brilliant = detectBrilliantMove({
    ply: rxd4.ply,
    fenBefore: rxd4.fenBefore,
    fenAfter: rxd4.fenAfter,
    from: rxd4.from,
    to: rxd4.to,
    color: rxd4.color,
    evalBefore: { type: 'cp', value: 240 },
    evalAfter: { type: 'cp', value: 260 },
    winPercentAfter: 72,
    winPercentLoss: 0,
    baseClassification: 'best',
  });
  assert.ok(rxd4Brilliant, 'Kasparov Immortal 24. Rxd4 should be detected as brilliant');
  assert.equal(rxd4Brilliant.piece, 'r');

  // Turkish reason for allowed forced mate & missed forced mate
  const allowedMateReason = generateMoveReason({
    fenBefore: opera.plies[0].fenBefore,
    fenAfter: opera.plies[0].fenAfter,
    from: opera.plies[0].from,
    to: opera.plies[0].to,
    san: opera.plies[0].san,
    color: 'b',
    classification: 'blunder',
    evalBefore: { type: 'cp', value: 10 },
    evalAfter: { type: 'mate', value: 2 },
    bestMoveSan: 'g6',
  });
  assert.equal(allowedMateReason, '2 hamlede mata izin verdi.');

  const missedMateReason = generateMoveReason({
    fenBefore: opera.plies[0].fenBefore,
    fenAfter: opera.plies[0].fenAfter,
    from: opera.plies[0].from,
    to: opera.plies[0].to,
    san: opera.plies[0].san,
    color: 'w',
    classification: 'blunder',
    evalBefore: { type: 'mate', value: 3 },
    evalAfter: { type: 'cp', value: 50 },
    bestMoveSan: 'Qh7+',
  });
  assert.equal(missedMateReason, '3 hamlede matı kaçırdı.');
  console.log('   OK: Brilliant (!!) detection & Turkish reasons verified.');

  console.log('6c) Testing Puzzle helpers (getPuzzleMistakes & evaluatePuzzleAttempt)...');
  const fakeMistakeWhite: EvaluatedPly = {
    ...opera.plies[0],
    evalBefore: { type: 'cp', value: 100 },
    evalAfter: { type: 'cp', value: -150 },
    winPercentBefore: 59,
    winPercentAfter: 36,
    winPercentLoss: 23,
    cpLoss: 250,
    classification: 'blunder',
    accuracy: 35,
    bestMoveUci: 'd2d4',
    bestMoveSan: 'd4',
    bestMoveFrom: 'd2',
    bestMoveTo: 'd4',
    pvUci: ['d2d4'],
    pvSan: ['d4'],
    depth: 12,
    isPuzzleMistake: true,
  };
  const fakeMistakeBlack: EvaluatedPly = {
    ...opera.plies[1],
    evalBefore: { type: 'cp', value: 0 },
    evalAfter: { type: 'cp', value: 220 },
    winPercentBefore: 50,
    winPercentAfter: 69,
    winPercentLoss: 19,
    cpLoss: 220,
    classification: 'mistake',
    accuracy: 42,
    bestMoveUci: 'c7c5',
    bestMoveSan: 'c5',
    bestMoveFrom: 'c7',
    bestMoveTo: 'c5',
    pvUci: ['c7c5'],
    pvSan: ['c5'],
    depth: 12,
    isPuzzleMistake: true,
  };
  const syntheticAnalysis = {
    ...analysis,
    plies: [fakeMistakeWhite, fakeMistakeBlack, analysis.plies[2]],
  };
  assert.equal(getPuzzleMistakes(syntheticAnalysis, 'all').length, 2);
  assert.equal(getPuzzleMistakes(syntheticAnalysis, 'w').length, 1);
  assert.equal(getPuzzleMistakes(syntheticAnalysis, 'b').length, 1);
  assert.equal(evaluatePuzzleAttempt(fakeMistakeWhite, 'd2d4'), 'correct');
  assert.equal(evaluatePuzzleAttempt(fakeMistakeWhite, 'e2e4'), 'same_mistake');
  assert.equal(evaluatePuzzleAttempt(fakeMistakeWhite, 'a2a3'), 'wrong');
  assert.equal(
    evaluatePuzzleAttempt(fakeMistakeWhite, 'g1f3', { type: 'cp', value: 95 }),
    'correct'
  );
  console.log('   OK: Puzzle helpers verified.');

  console.log('7) Testing real public/stockfish/stockfish-19-lite-single.js + .wasm...');
  const sfJsPath = resolve(process.cwd(), 'public/stockfish/stockfish-19-lite-single.js');
  const sfWasmPath = resolve(process.cwd(), 'public/stockfish/stockfish-19-lite-single.wasm');
  const nmSfJsPath = resolve(process.cwd(), 'node_modules/stockfish/bin/stockfish-19-lite-single.js');
  const nmSfWasmPath = resolve(process.cwd(), 'node_modules/stockfish/bin/stockfish-19-lite-single.wasm');
  assert.ok(existsSync(sfJsPath), 'Missing public/stockfish/stockfish-19-lite-single.js');
  assert.ok(existsSync(sfWasmPath), 'Missing public/stockfish/stockfish-19-lite-single.wasm');
  assert.equal(readFileSync(sfJsPath).equals(readFileSync(nmSfJsPath)), true, 'public JS differs from node_modules');
  assert.equal(readFileSync(sfWasmPath).equals(readFileSync(nmSfWasmPath)), true, 'public WASM differs from node_modules');

  const bestMove = await new Promise<string>((resolveBest, rejectBest) => {
    const child = spawn(process.execPath, [nmSfJsPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdoutBuf = '';
    let gotUciOk = false;
    let gotReadyOk = false;
    const timeout = setTimeout(() => {
      child.kill();
      rejectBest(new Error('Stockfish WASM timed out during UCI verification'));
    }, 15000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (line === 'uciok') {
          gotUciOk = true;
          child.stdin.write('isready\n');
        } else if (line === 'readyok' && !gotReadyOk) {
          gotReadyOk = true;
          child.stdin.write('position startpos\n');
          child.stdin.write('go depth 8\n');
        } else if (line.startsWith('bestmove ')) {
          clearTimeout(timeout);
          const move = line.split(/\s+/)[1] ?? '';
          child.stdin.write('quit\n');
          child.kill();
          resolveBest(move);
        }
      }
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      rejectBest(err);
    });

    child.stdin.write('uci\n');
  });

  assert.match(bestMove, /^[a-h][1-8][a-h][1-8][qrbn]?$/);
  console.log(`   OK: Stockfish 19 Lite WASM initialized cleanly and returned bestmove ${bestMove}!`);

  console.log('ALL ENGINE VERIFICATION CHECKS PASSED!');
}

main().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
