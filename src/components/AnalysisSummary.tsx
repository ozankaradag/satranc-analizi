import React from 'react';
import {
  formatEvalScore,
  type AnalysisDepth,
  type AnalysisProgress,
  type EvalScore,
  type EvaluatedPly,
  type GameAnalysis,
  type MoveClassification,
  type MultiPvLine,
} from '../engine/index.ts';

interface EngineStripProps {
  depth: AnalysisDepth;
  isAnalyzing: boolean;
  progress: AnalysisProgress | null;
  currentScore: EvalScore | null;
  selectedEval?: EvaluatedPly;
  isVariation: boolean;
  liveEngineEnabled: boolean;
  onToggleLiveEngine: () => void;
  liveLines: MultiPvLine[];
  isLiveSearching: boolean;
  onPlayPvMove?: (from: string, to: string) => void;
}

function getReasonGlyph(
  cls: MoveClassification
): { symbol: string; color: string } | null {
  switch (cls) {
    case 'brilliant':
      return { symbol: '!!', color: 'var(--color-brilliant)' };
    case 'best':
      return { symbol: '!', color: 'var(--color-best)' };
    case 'inaccuracy':
      return { symbol: '?!', color: 'var(--color-inaccuracy)' };
    case 'mistake':
      return { symbol: '?', color: 'var(--color-mistake)' };
    case 'blunder':
      return { symbol: '??', color: 'var(--color-blunder)' };
    default:
      return null;
  }
}

export const EngineStrip: React.FC<EngineStripProps> = ({
  depth,
  isAnalyzing,
  progress,
  currentScore,
  selectedEval,
  isVariation,
  liveEngineEnabled,
  onToggleLiveEngine,
  liveLines,
  isLiveSearching,
  onPlayPvMove,
}) => {
  const liveActive = (liveEngineEnabled || isVariation) && !isAnalyzing;
  const topLive = liveActive ? liveLines[0] : undefined;
  const displayScore = topLive?.score ?? currentScore;
  const evalLabel = displayScore ? formatEvalScore(displayScore) : '—';

  const showBestHint =
    !isVariation &&
    !liveActive &&
    selectedEval &&
    selectedEval.bestMoveSan &&
    selectedEval.bestMoveUci !== selectedEval.uci &&
    (selectedEval.classification === 'inaccuracy' ||
      selectedEval.classification === 'mistake' ||
      selectedEval.classification === 'blunder');

  const hasStaticPv = !isVariation && selectedEval && selectedEval.pvSan.length > 0;
  const staticPvText = hasStaticPv
    ? selectedEval.pvSan.slice(0, 7).join(' ')
    : isAnalyzing && progress
      ? progress.message
      : 'Analiz bekleniyor';

  const progressScale = progress
    ? Math.max(0.02, Math.min(1, progress.percent / 100))
    : 0;

  const displayDepth = liveActive
    ? (topLive?.depth ?? depth)
    : (selectedEval?.depth ?? depth);

  const showReason = !isVariation && selectedEval?.reason;
  const reasonGlyph = selectedEval ? getReasonGlyph(selectedEval.classification) : null;

  return (
    <>
      <div className="graphite engine-strip" role="status" aria-live="polite">
        <div className="engine-strip-top">
          <div className="engine-meta-row">
            <span className="engine-title">Stockfish 19</span>
            <span className="engine-depth-tag">
              {isAnalyzing && progress
                ? `Derinlik ${depth}  %${progress.percent}`
                : liveActive && isLiveSearching && liveLines.length === 0
                  ? 'Hesaplanıyor...'
                  : `Derinlik ${displayDepth}`}
            </span>
            <button
              type="button"
              className={`engine-live-toggle ${liveActive ? 'active' : ''}`}
              onClick={onToggleLiveEngine}
              disabled={isAnalyzing}
              title="Canlı Top 3 varyasyon motorunu aç/kapat"
            >
              Canlı Top 3
            </button>
          </div>
          <span className="engine-eval-score">{evalLabel}</span>
        </div>

        {liveActive ? (
          liveLines.length > 0 ? (
            <div className="multipv-list" aria-label="Canlı en iyi 3 devam yolu">
              {liveLines.slice(0, 3).map((line) => (
                <button
                  key={line.multipv}
                  type="button"
                  className="multipv-row"
                  onClick={() => {
                    if (onPlayPvMove && line.bestMoveFrom && line.bestMoveTo) {
                      onPlayPvMove(line.bestMoveFrom, line.bestMoveTo);
                    }
                  }}
                  title="İlk hamleyi tahtada dene"
                >
                  <span className="multipv-score">{formatEvalScore(line.score)}</span>
                  <span className="multipv-pv">{line.pvSan.slice(0, 7).join(' ')}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="engine-pv-row">
              <span className="engine-pv-muted">
                {isLiveSearching ? 'En iyi 3 devam yolu hesaplanıyor...' : 'Oyun sonu konumu'}
              </span>
            </div>
          )
        ) : (
          <div className="engine-pv-row">
            <span
              className={hasStaticPv ? 'engine-pv-token' : 'engine-pv-muted'}
              title={staticPvText}
            >
              {staticPvText}
            </span>
            {showBestHint && (
              <span className="engine-best-hint">
                En iyi
                <span className="engine-best-move">{selectedEval.bestMoveSan}</span>
              </span>
            )}
          </div>
        )}

        {isAnalyzing && progress && (
          <div className="engine-progress-track">
            <div
              className="engine-progress-fill"
              style={{ transform: `scaleX(${progressScale.toFixed(4)})` }}
            />
          </div>
        )}
      </div>

      {showReason && (
        <div
          className={`reason-strip ${
            selectedEval.classification === 'brilliant' ? 'reason-strip--brilliant' : ''
          }`}
        >
          {reasonGlyph && (
            <span className="reason-glyph" style={{ color: reasonGlyph.color }}>
              {reasonGlyph.symbol}
            </span>
          )}
          <span>{selectedEval.reason}</span>
        </div>
      )}
    </>
  );
};

interface AnalysisSummaryProps {
  analysis: GameAnalysis | null;
  isAnalyzing: boolean;
}

export const AnalysisSummary: React.FC<AnalysisSummaryProps> = ({
  analysis,
  isAnalyzing,
}) => {
  if (!analysis) {
    return (
      <div className="accuracy-strip">
        <div className="accuracy-idle">
          {isAnalyzing
            ? 'Oyun analiz ediliyor...'
            : 'Doğruluk ve hata özeti için Analiz Et düğmesine tıklayın.'}
        </div>
      </div>
    );
  }

  return (
    <div className="accuracy-strip" aria-label="Doğruluk ve hata özeti">
      <div className="accuracy-row">
        <span className="accuracy-side">
          <span className="side-square white" />
          Beyaz
        </span>
        <span className="accuracy-pct">%{analysis.white.accuracy.toFixed(1)}</span>
        <span className="accuracy-counts">
          {analysis.white.counts.brilliant > 0 && (
            <span className="accuracy-count-item" title="Parlak Hamle">
              {analysis.white.counts.brilliant}
              <span style={{ color: 'var(--color-brilliant)' }}>!!</span>
            </span>
          )}
          <span className="accuracy-count-item" title="Büyük Hata">
            {analysis.white.counts.blunder}
            <span style={{ color: 'var(--color-blunder)' }}>??</span>
          </span>
          <span className="accuracy-count-item" title="Hata">
            {analysis.white.counts.mistake}
            <span style={{ color: 'var(--color-mistake)' }}>?</span>
          </span>
          <span className="accuracy-count-item" title="Kusur">
            {analysis.white.counts.inaccuracy}
            <span style={{ color: 'var(--color-inaccuracy)' }}>?!</span>
          </span>
        </span>
      </div>

      <div className="accuracy-row">
        <span className="accuracy-side">
          <span className="side-square black" />
          Siyah
        </span>
        <span className="accuracy-pct">%{analysis.black.accuracy.toFixed(1)}</span>
        <span className="accuracy-counts">
          {analysis.black.counts.brilliant > 0 && (
            <span className="accuracy-count-item" title="Parlak Hamle">
              {analysis.black.counts.brilliant}
              <span style={{ color: 'var(--color-brilliant)' }}>!!</span>
            </span>
          )}
          <span className="accuracy-count-item" title="Büyük Hata">
            {analysis.black.counts.blunder}
            <span style={{ color: 'var(--color-blunder)' }}>??</span>
          </span>
          <span className="accuracy-count-item" title="Hata">
            {analysis.black.counts.mistake}
            <span style={{ color: 'var(--color-mistake)' }}>?</span>
          </span>
          <span className="accuracy-count-item" title="Kusur">
            {analysis.black.counts.inaccuracy}
            <span style={{ color: 'var(--color-inaccuracy)' }}>?!</span>
          </span>
        </span>
      </div>
    </div>
  );
};
