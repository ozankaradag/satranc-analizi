import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import {
  analyzeGame,
  evalToWinPercent,
  evaluatePuzzleAttempt,
  getPuzzleMistakes,
  parsePgn,
  SAMPLE_GAMES,
  StockfishWorkerClient,
  type AnalysisDepth,
  type AnalysisProgress,
  type EvaluatedPly,
  type GameAnalysis,
  type MultiPvLine,
  type ParsedGame,
  type PuzzleSideFilter,
} from './engine/index.ts';
import {
  ChessBoard,
  type BoardArrow,
  type BoardTheme,
  type SquareBadge,
} from './components/ChessBoard.tsx';
import { EvalBar } from './components/EvalBar.tsx';
import { EvalGraph } from './components/EvalGraph.tsx';
import { MoveList } from './components/MoveList.tsx';
import { AnalysisSummary, EngineStrip } from './components/AnalysisSummary.tsx';
import { PgnModal } from './components/PgnModal.tsx';
import { PuzzlePanel, type PuzzleStatus } from './components/PuzzlePanel.tsx';

const DEPTHS: AnalysisDepth[] = [12, 15, 18];

const BOARD_THEMES: Array<{ id: BoardTheme; label: string }> = [
  { id: 'ice', label: 'Buz' },
  { id: 'wood', label: 'Ahşap' },
  { id: 'green', label: 'Yeşil' },
];

type WorkbenchMode = 'review' | 'puzzle';

export const App: React.FC = () => {
  const [game, setGame] = useState<ParsedGame>(() => parsePgn(SAMPLE_GAMES[0].pgn));
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [boardTheme, setBoardTheme] = useState<BoardTheme>('ice');
  const [depth, setDepth] = useState<AnalysisDepth>(12);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [evaluatedPlies, setEvaluatedPlies] = useState<Map<number, EvaluatedPly>>(
    () => new Map()
  );
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Free variation exploration
  const [variationFen, setVariationFen] = useState<string | null>(null);
  const [variationLastMove, setVariationLastMove] = useState<{
    from: string;
    to: string;
  } | null>(null);

  // Live Multi-PV Top 3 engine
  const [liveEngineEnabled, setLiveEngineEnabled] = useState<boolean>(false);
  const [liveLines, setLiveLines] = useState<MultiPvLine[]>([]);
  const [isLiveSearching, setIsLiveSearching] = useState<boolean>(false);
  const liveEngineRef = useRef<StockfishWorkerClient | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);

  // Puzzle drill mode ("Hatalarından Çalış")
  const [workbenchMode, setWorkbenchMode] = useState<WorkbenchMode>('review');
  const [puzzleSideFilter, setPuzzleSideFilter] = useState<PuzzleSideFilter>('all');
  const [puzzleIndex, setPuzzleIndex] = useState<number>(0);
  const [puzzleStatus, setPuzzleStatus] = useState<PuzzleStatus>('idle');
  const [puzzleHintShown, setPuzzleHintShown] = useState<boolean>(false);
  const [puzzleBoardFen, setPuzzleBoardFen] = useState<string | null>(null);
  const [puzzleLastMove, setPuzzleLastMove] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [solvedPuzzlePlies, setSolvedPuzzlePlies] = useState<Set<number>>(
    () => new Set()
  );

  const [isPgnModalOpen, setIsPgnModalOpen] = useState<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);

  const isVariation = variationFen !== null;

  const allMistakeCount = useMemo(
    () => (analysis ? getPuzzleMistakes(analysis, 'all').length : 0),
    [analysis]
  );

  const puzzles = useMemo(
    () => (analysis ? getPuzzleMistakes(analysis, puzzleSideFilter) : []),
    [analysis, puzzleSideFilter]
  );

  const currentPuzzle = workbenchMode === 'puzzle' ? puzzles[puzzleIndex] : undefined;

  const resetPuzzleUi = useCallback(() => {
    setPuzzleStatus('idle');
    setPuzzleHintShown(false);
    setPuzzleBoardFen(null);
    setPuzzleLastMove(null);
  }, []);

  const stopLiveEngine = useCallback((terminate = false) => {
    liveAbortRef.current?.abort();
    liveAbortRef.current = null;
    setIsLiveSearching(false);
    if (terminate && liveEngineRef.current) {
      liveEngineRef.current.terminate();
      liveEngineRef.current = null;
    }
  }, []);

  const goToPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(game.plies.length, ply));
      setCurrentPly(clamped);
      setVariationFen(null);
      setVariationLastMove(null);
    },
    [game.plies.length]
  );

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isPgnModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setFlipped((v) => !v);
        return;
      }

      if (workbenchMode !== 'review') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToPly(currentPly - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToPly(currentPly + 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToPly(game.plies.length);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPly, game.plies.length, goToPly, isPgnModalOpen, workbenchMode]);

  // Cleanup workers on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      liveAbortRef.current?.abort();
      liveEngineRef.current?.terminate();
      liveEngineRef.current = null;
    };
  }, []);

  // Auto-orient board when switching to a puzzle
  useEffect(() => {
    if (workbenchMode === 'puzzle' && currentPuzzle) {
      setFlipped(currentPuzzle.color === 'b');
    }
  }, [workbenchMode, currentPuzzle]);

  const selectedPly = currentPly > 0 ? game.plies[currentPly - 1] : undefined;
  const selectedEval = currentPly > 0 ? evaluatedPlies.get(currentPly) : undefined;

  const reviewFen = variationFen ?? selectedPly?.fenAfter ?? game.initialFen;
  const activeFen =
    workbenchMode === 'puzzle' && currentPuzzle
      ? (puzzleBoardFen ?? currentPuzzle.fenBefore)
      : reviewFen;

  const activeLastMove =
    workbenchMode === 'puzzle'
      ? puzzleLastMove
      : isVariation
        ? variationLastMove
        : selectedPly
          ? { from: selectedPly.from, to: selectedPly.to }
          : null;

  // Run Live Multi-PV Top 3 whenever toggled ON or exploring a free variation
  const shouldRunLiveMultiPv =
    workbenchMode === 'review' &&
    !isAnalyzing &&
    (liveEngineEnabled || isVariation);

  useEffect(() => {
    if (!shouldRunLiveMultiPv) {
      stopLiveEngine(false);
      setLiveLines([]);
      return;
    }

    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;

    if (!liveEngineRef.current) {
      liveEngineRef.current = new StockfishWorkerClient();
    }

    setIsLiveSearching(true);
    setLiveLines([]);

    const liveDepth = Math.min(depth, 15);
    void liveEngineRef.current
      .evaluateLiveMultiPv(reviewFen, {
        depth: liveDepth,
        multiPv: 3,
        signal: controller.signal,
        onUpdate: (lines) => {
          if (!controller.signal.aborted) {
            setLiveLines(lines);
          }
        },
      })
      .then((finalLines) => {
        if (!controller.signal.aborted) {
          setLiveLines(finalLines);
          setIsLiveSearching(false);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!controller.signal.aborted) {
          setIsLiveSearching(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [shouldRunLiveMultiPv, reviewFen, depth, stopLiveEngine]);

  const stopAnalysis = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsAnalyzing(false);
  }, []);

  const startAnalysis = useCallback(async () => {
    stopLiveEngine(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setWorkbenchMode('review');
    setIsAnalyzing(true);
    setAnalysis(null);
    setEvaluatedPlies(new Map());
    setAnalysisError(null);
    setSolvedPuzzlePlies(new Set());
    resetPuzzleUi();
    setProgress({
      phase: 'initializing',
      currentPly: 0,
      totalPlies: game.plies.length,
      percent: 0,
      message: 'Stockfish başlatılıyor...',
    });

    try {
      const result = await analyzeGame(game, {
        depth,
        signal: controller.signal,
        onProgress: (p) => {
          setProgress(p);
          if (p.latestPly) {
            const latest = p.latestPly;
            setEvaluatedPlies((prev) => {
              const next = new Map(prev);
              next.set(latest.ply, latest);
              return next;
            });
          }
        },
      });

      const finalMap = new Map<number, EvaluatedPly>();
      for (const ep of result.plies) {
        finalMap.set(ep.ply, ep);
      }
      setEvaluatedPlies(finalMap);
      setAnalysis(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // stopped cleanly
      } else {
        setAnalysisError(
          err instanceof Error
            ? err.message
            : 'Analiz sırasında beklenmeyen bir hata oluştu.'
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsAnalyzing(false);
    }
  }, [game, depth, stopLiveEngine, resetPuzzleUi]);

  const handleGameLoaded = useCallback(
    (newGame: ParsedGame) => {
      stopAnalysis();
      stopLiveEngine(false);
      setGame(newGame);
      setCurrentPly(0);
      setWorkbenchMode('review');
      setAnalysis(null);
      setEvaluatedPlies(new Map());
      setProgress(null);
      setAnalysisError(null);
      setVariationFen(null);
      setVariationLastMove(null);
      setLiveLines([]);
      setSolvedPuzzlePlies(new Set());
      setPuzzleIndex(0);
      resetPuzzleUi();
    },
    [stopAnalysis, stopLiveEngine, resetPuzzleUi]
  );

  // Handle user moves on the board (both Review free-variation and Puzzle drill!)
  const handleUserMove = useCallback(
    (from: string, to: string) => {
      if (workbenchMode === 'puzzle') {
        if (!currentPuzzle) return;
        if (puzzleStatus === 'correct' || puzzleStatus === 'revealed') return;

        try {
          const chess = new Chess(currentPuzzle.fenBefore);
          const moved = chess.move({ from, to, promotion: 'q' });
          if (!moved) return;

          const attemptUci = `${moved.from}${moved.to}${moved.promotion ?? ''}`;
          const result = evaluatePuzzleAttempt(currentPuzzle, attemptUci);
          setPuzzleStatus(result);

          if (result === 'correct') {
            setPuzzleBoardFen(chess.fen());
            setPuzzleLastMove({ from: moved.from, to: moved.to });
            setPuzzleHintShown(false);
            setSolvedPuzzlePlies((prev) => {
              const next = new Set(prev);
              next.add(currentPuzzle.ply);
              return next;
            });
          }
        } catch {
          // ignore illegal move
        }
        return;
      }

      try {
        const chess = new Chess(reviewFen);
        const moved = chess.move({ from, to, promotion: 'q' });
        if (!moved) return;
        setVariationFen(chess.fen());
        setVariationLastMove({ from: moved.from, to: moved.to });
      } catch {
        // ignore illegal move
      }
    },
    [workbenchMode, currentPuzzle, puzzleStatus, reviewFen]
  );

  const handleRevealPuzzleSolution = useCallback(() => {
    if (!currentPuzzle || !currentPuzzle.bestMoveFrom || !currentPuzzle.bestMoveTo) {
      return;
    }
    try {
      const chess = new Chess(currentPuzzle.fenBefore);
      const promo =
        currentPuzzle.bestMoveUci.length >= 5
          ? currentPuzzle.bestMoveUci[4]
          : undefined;
      const moved = chess.move({
        from: currentPuzzle.bestMoveFrom,
        to: currentPuzzle.bestMoveTo,
        promotion: promo,
      });
      if (moved) {
        setPuzzleBoardFen(chess.fen());
        setPuzzleLastMove({ from: moved.from, to: moved.to });
      }
    } catch {
      // ignore
    }
    setPuzzleHintShown(false);
    setPuzzleStatus('revealed');
  }, [currentPuzzle]);

  const currentScore = useMemo(() => {
    if (workbenchMode === 'puzzle' && currentPuzzle) {
      return puzzleStatus === 'correct' || puzzleStatus === 'revealed'
        ? currentPuzzle.evalBefore
        : null;
    }
    if (shouldRunLiveMultiPv && liveLines[0]) {
      return liveLines[0].score;
    }
    if (selectedEval) return selectedEval.evalAfter;
    if (currentPly === 0 && analysis) return analysis.initialEval;
    return null;
  }, [
    workbenchMode,
    currentPuzzle,
    puzzleStatus,
    shouldRunLiveMultiPv,
    liveLines,
    selectedEval,
    currentPly,
    analysis,
  ]);

  const currentWinPercent = useMemo(() => {
    if (workbenchMode === 'puzzle') {
      return currentScore ? evalToWinPercent(currentScore) : 50;
    }
    if (shouldRunLiveMultiPv && liveLines[0]) {
      return evalToWinPercent(liveLines[0].score);
    }
    if (selectedEval) return selectedEval.winPercentAfter;
    if (currentPly === 0 && analysis) return analysis.initialWinPercent;
    return 50;
  }, [
    workbenchMode,
    currentScore,
    shouldRunLiveMultiPv,
    liveLines,
    selectedEval,
    currentPly,
    analysis,
  ]);

  const boardArrows = useMemo<BoardArrow[]>(() => {
    if (workbenchMode === 'puzzle') {
      if (
        currentPuzzle &&
        puzzleHintShown &&
        currentPuzzle.bestMoveFrom &&
        currentPuzzle.bestMoveTo
      ) {
        return [
          {
            from: currentPuzzle.bestMoveFrom,
            to: currentPuzzle.bestMoveTo,
            color: 'var(--color-accent)',
            opacity: 0.82,
          },
        ];
      }
      return [];
    }

    // Live Multi-PV arrow when exploring variation or live engine enabled
    if (shouldRunLiveMultiPv && liveLines[0]?.bestMoveFrom && liveLines[0]?.bestMoveTo) {
      return [
        {
          from: liveLines[0].bestMoveFrom,
          to: liveLines[0].bestMoveTo,
          color: 'var(--color-accent)',
          opacity: 0.78,
        },
      ];
    }

    if (isVariation || !selectedEval) return [];
    const list: BoardArrow[] = [];
    const playedIsBest =
      selectedEval.bestMoveUci === selectedEval.uci ||
      (selectedEval.bestMoveFrom === selectedEval.from &&
        selectedEval.bestMoveTo === selectedEval.to);

    if (selectedEval.classification === 'brilliant') {
      list.push({
        from: selectedEval.from,
        to: selectedEval.to,
        color: 'var(--color-brilliant)',
        opacity: 0.82,
      });
      return list;
    }

    if (
      !playedIsBest &&
      (selectedEval.classification === 'inaccuracy' ||
        selectedEval.classification === 'mistake' ||
        selectedEval.classification === 'blunder')
    ) {
      const playedColor =
        selectedEval.classification === 'blunder'
          ? 'var(--color-blunder)'
          : selectedEval.classification === 'mistake'
            ? 'var(--color-mistake)'
            : 'var(--color-inaccuracy)';
      list.push({
        from: selectedEval.from,
        to: selectedEval.to,
        color: playedColor,
        opacity: 0.68,
      });
    }

    if (selectedEval.bestMoveFrom && selectedEval.bestMoveTo) {
      list.push({
        from: selectedEval.bestMoveFrom,
        to: selectedEval.bestMoveTo,
        color: 'var(--color-best)',
        opacity: 0.8,
      });
    }

    return list;
  }, [
    workbenchMode,
    currentPuzzle,
    puzzleHintShown,
    shouldRunLiveMultiPv,
    liveLines,
    isVariation,
    selectedEval,
  ]);

  const squareBadge = useMemo<SquareBadge | null>(() => {
    if (workbenchMode === 'puzzle' || isVariation || !selectedEval || !selectedPly) {
      return null;
    }
    if (selectedEval.classification === 'brilliant') {
      return {
        square: selectedPly.to,
        symbol: '!!',
        color: 'var(--color-brilliant)',
        title: `${selectedPly.san} — Parlak`,
      };
    }
    if (selectedEval.classification === 'inaccuracy') {
      return {
        square: selectedPly.to,
        symbol: '?!',
        color: 'var(--color-inaccuracy)',
        title: `${selectedPly.san} — Kusur`,
      };
    }
    if (selectedEval.classification === 'mistake') {
      return {
        square: selectedPly.to,
        symbol: '?',
        color: 'var(--color-mistake)',
        title: `${selectedPly.san} — Hata`,
      };
    }
    if (selectedEval.classification === 'blunder') {
      return {
        square: selectedPly.to,
        symbol: '??',
        color: 'var(--color-blunder)',
        title: `${selectedPly.san} — Büyük Hata`,
      };
    }
    return null;
  }, [workbenchMode, isVariation, selectedEval, selectedPly]);

  const topPlayer = flipped
    ? {
        name: game.meta.white,
        elo: game.meta.whiteElo,
        side: 'white' as const,
        accuracy: analysis?.white.accuracy,
      }
    : {
        name: game.meta.black,
        elo: game.meta.blackElo,
        side: 'black' as const,
        accuracy: analysis?.black.accuracy,
      };

  const bottomPlayer = flipped
    ? {
        name: game.meta.black,
        elo: game.meta.blackElo,
        side: 'black' as const,
        accuracy: analysis?.black.accuracy,
      }
    : {
        name: game.meta.white,
        elo: game.meta.whiteElo,
        side: 'white' as const,
        accuracy: analysis?.white.accuracy,
      };

  return (
    <div className="studio-shell">
      {/* Swiss Header */}
      <header className="studio-topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <h1 className="brand-wordmark">Satranç Analizi</h1>
            <span className="topbar-sep" aria-hidden="true" />
            <div className="topbar-game-info">
              <span className="topbar-players">
                {game.meta.white} — {game.meta.black}
              </span>
              {game.meta.result && (
                <span className="topbar-result">{game.meta.result}</span>
              )}
              {(game.meta.eco || game.meta.opening) && (
                <span className="topbar-opening">
                  {[game.meta.eco, game.meta.opening].filter(Boolean).join(' ')}
                </span>
              )}
            </div>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="key"
              onClick={() => setIsPgnModalOpen(true)}
            >
              PGN Yükle
            </button>

            <div className="tray" role="group" aria-label="Tahta teması">
              {BOARD_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`tray-btn ${boardTheme === t.id ? 'active' : ''}`}
                  onClick={() => setBoardTheme(t.id)}
                  title={`${t.label} tahta`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="tray" role="group" aria-label="Analiz derinliği">
              {DEPTHS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`tray-btn tray-btn--mono ${depth === d ? 'active' : ''}`}
                  onClick={() => setDepth(d)}
                  disabled={isAnalyzing}
                  title={`Derinlik ${d}`}
                >
                  {d}
                </button>
              ))}
            </div>

            {isAnalyzing ? (
              <button
                type="button"
                className="key key--danger"
                onClick={stopAnalysis}
              >
                Durdur
              </button>
            ) : (
              <button
                type="button"
                className="key key--primary"
                onClick={() => void startAnalysis()}
              >
                Analiz Et
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Swiss Workspace */}
      <main className="studio-main">
        {/* Left: Board + Architectural EvalBar */}
        <section className="board-stage" aria-label="Oyun tahtası">
          <div className="board-column">
            <div className="player-strip">
              <div className="player-strip-left">
                <span className={`side-square ${topPlayer.side}`} />
                <span className="player-strip-name">{topPlayer.name}</span>
                {topPlayer.elo && (
                  <span className="player-strip-elo">{topPlayer.elo}</span>
                )}
              </div>
              {topPlayer.accuracy !== undefined && (
                <span className="player-strip-acc">
                  %{topPlayer.accuracy.toFixed(1)}
                </span>
              )}
            </div>

            <div className="board-row">
              <EvalBar
                score={currentScore}
                winPercent={currentWinPercent}
                flipped={flipped}
              />
              <ChessBoard
                fen={activeFen}
                flipped={flipped}
                boardTheme={boardTheme}
                lastMove={activeLastMove}
                arrows={boardArrows}
                badge={squareBadge}
                onUserMove={handleUserMove}
              />
            </div>

            <div className="player-strip">
              <div className="player-strip-left">
                <span className={`side-square ${bottomPlayer.side}`} />
                <span className="player-strip-name">{bottomPlayer.name}</span>
                {bottomPlayer.elo && (
                  <span className="player-strip-elo">{bottomPlayer.elo}</span>
                )}
              </div>
              {bottomPlayer.accuracy !== undefined && (
                <span className="player-strip-acc">
                  %{bottomPlayer.accuracy.toFixed(1)}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Right: Unified Cut Instrument Workbench */}
        <aside className="cut workbench-panel" aria-label="Analiz paneli">
          {/* Mode Switcher: Review vs Mistake Puzzle Drill */}
          <div className="mode-bar" role="tablist" aria-label="Çalışma modu">
            <button
              type="button"
              role="tab"
              aria-selected={workbenchMode === 'review'}
              className={`mode-tab ${workbenchMode === 'review' ? 'active' : ''}`}
              onClick={() => setWorkbenchMode('review')}
            >
              İnceleme
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={workbenchMode === 'puzzle'}
              className={`mode-tab ${workbenchMode === 'puzzle' ? 'active' : ''}`}
              disabled={!analysis || isAnalyzing}
              onClick={() => {
                setWorkbenchMode('puzzle');
                setPuzzleIndex(0);
                resetPuzzleUi();
              }}
              title={
                analysis
                  ? 'Maçtaki hataları ve büyük hataları tekrar çöz'
                  : 'Önce oyunu analiz edin'
              }
            >
              <span>Hatalarından Çalış</span>
              {analysis && <span className="mode-count">{allMistakeCount}</span>}
            </button>
          </div>

          {workbenchMode === 'puzzle' && analysis ? (
            <PuzzlePanel
              sideFilter={puzzleSideFilter}
              onChangeSideFilter={(f) => {
                setPuzzleSideFilter(f);
                setPuzzleIndex(0);
                resetPuzzleUi();
              }}
              puzzles={puzzles}
              currentIndex={puzzleIndex}
              solvedCount={solvedPuzzlePlies.size}
              status={puzzleStatus}
              hintShown={puzzleHintShown}
              onToggleHint={() => setPuzzleHintShown((v) => !v)}
              onRevealSolution={handleRevealPuzzleSolution}
              onRetry={resetPuzzleUi}
              onPrev={() => {
                setPuzzleIndex((i) => Math.max(0, i - 1));
                resetPuzzleUi();
              }}
              onNext={() => {
                setPuzzleIndex((i) => Math.min(puzzles.length - 1, i + 1));
                resetPuzzleUi();
              }}
            />
          ) : (
            <>
              <EngineStrip
                depth={depth}
                isAnalyzing={isAnalyzing}
                progress={progress}
                currentScore={currentScore}
                selectedEval={selectedEval}
                isVariation={isVariation}
                liveEngineEnabled={liveEngineEnabled}
                onToggleLiveEngine={() => setLiveEngineEnabled((v) => !v)}
                liveLines={liveLines}
                isLiveSearching={isLiveSearching}
                onPlayPvMove={handleUserMove}
              />

              {analysisError && (
                <div className="inline-error-strip" role="alert">
                  {analysisError}
                </div>
              )}

              {isVariation && (
                <div className="variation-strip">
                  <span>Serbest varyasyon inceleniyor</span>
                  <button
                    type="button"
                    className="key key--sm"
                    onClick={() => {
                      setVariationFen(null);
                      setVariationLastMove(null);
                    }}
                  >
                    Maça Dön
                  </button>
                </div>
              )}

              <MoveList
                plies={game.plies}
                evaluatedPlies={evaluatedPlies}
                currentPly={currentPly}
                onSelectPly={goToPly}
              />

              {/* Tactile Keycap Playback Bar */}
              <div
                className="playback-bar"
                role="toolbar"
                aria-label="Hamle kontrolleri"
              >
                <button
                  type="button"
                  className="key key--sm"
                  onClick={() => goToPly(0)}
                  disabled={currentPly === 0 && !isVariation}
                  title="Başlangıç konumu (Home)"
                  aria-label="Başlangıç konumu"
                >
                  <ChevronFirst size={15} />
                </button>
                <button
                  type="button"
                  className="key key--sm"
                  onClick={() => goToPly(currentPly - 1)}
                  disabled={currentPly === 0 && !isVariation}
                  title="Önceki hamle (←)"
                  aria-label="Önceki hamle"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="key key--sm"
                  onClick={() => goToPly(currentPly + 1)}
                  disabled={currentPly >= game.plies.length && !isVariation}
                  title="Sonraki hamle (→)"
                  aria-label="Sonraki hamle"
                >
                  <ChevronRight size={15} />
                </button>
                <button
                  type="button"
                  className="key key--sm"
                  onClick={() => goToPly(game.plies.length)}
                  disabled={currentPly >= game.plies.length && !isVariation}
                  title="Son hamle (End)"
                  aria-label="Son hamle"
                >
                  <ChevronLast size={15} />
                </button>
                <button
                  type="button"
                  className="key key--sm"
                  onClick={() => setFlipped((v) => !v)}
                  title="Tahtayı çevir (F)"
                  aria-label="Tahtayı çevir"
                >
                  <RefreshCw size={14} />
                </button>
              </div>

              <EvalGraph
                totalPlies={game.plies.length}
                evaluatedPlies={evaluatedPlies}
                initialWinPercent={analysis?.initialWinPercent ?? 50}
                currentPly={currentPly}
                onSelectPly={goToPly}
              />

              <AnalysisSummary analysis={analysis} isAnalyzing={isAnalyzing} />
            </>
          )}
        </aside>
      </main>

      <PgnModal
        isOpen={isPgnModalOpen}
        onClose={() => setIsPgnModalOpen(false)}
        onGameLoaded={handleGameLoaded}
      />
    </div>
  );
};

export default App;
