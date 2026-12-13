import React from 'react';
import type {
  EvaluatedPly,
  PuzzleAttemptResult,
  PuzzleSideFilter,
} from '../engine/index.ts';

export type PuzzleStatus = PuzzleAttemptResult | 'idle' | 'revealed';

interface PuzzlePanelProps {
  sideFilter: PuzzleSideFilter;
  onChangeSideFilter: (filter: PuzzleSideFilter) => void;
  puzzles: EvaluatedPly[];
  currentIndex: number;
  solvedCount: number;
  status: PuzzleStatus;
  hintShown: boolean;
  onToggleHint: () => void;
  onRevealSolution: () => void;
  onRetry: () => void;
  onNext: () => void;
  onPrev: () => void;
}

const SIDE_FILTERS: Array<{ id: PuzzleSideFilter; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'w', label: 'Beyaz' },
  { id: 'b', label: 'Siyah' },
];

export const PuzzlePanel: React.FC<PuzzlePanelProps> = ({
  sideFilter,
  onChangeSideFilter,
  puzzles,
  currentIndex,
  solvedCount,
  status,
  hintShown,
  onToggleHint,
  onRevealSolution,
  onRetry,
  onNext,
  onPrev,
}) => {
  const current = puzzles[currentIndex];
  const isSolvedOrRevealed = status === 'correct' || status === 'revealed';

  return (
    <div className="puzzle-panel" aria-label="Hatalarından çalış alıştırması">
      <div className="puzzle-top">
        <div className="tray" role="group" aria-label="Taraf filtresi">
          {SIDE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`tray-btn ${sideFilter === f.id ? 'active' : ''}`}
              onClick={() => onChangeSideFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {puzzles.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span className="puzzle-counter">
              Soru {currentIndex + 1} / {puzzles.length}
            </span>
            <span className="puzzle-score-text">Doğru {solvedCount}</span>
          </div>
        )}
      </div>

      {!current ? (
        <div className="puzzle-empty">
          Bu seçim için hata veya büyük hata bulunamadı. Farklı bir taraf seçebilir veya inceleme sekmesine dönebilirsiniz.
        </div>
      ) : (
        <>
          <div className="puzzle-prompt">
            <div className="puzzle-turn">
              <span
                className={`side-square ${current.color === 'w' ? 'white' : 'black'}`}
              />
              <span>
                {current.color === 'w' ? 'Beyaz oynar' : 'Siyah oynar'}
              </span>
              <span className="puzzle-score-text">
                Hamle {current.moveNumber}
              </span>
            </div>

            <div className="puzzle-played">
              Maçta oynanan:{' '}
              <span className="puzzle-played-san">
                {current.san} {current.classification === 'blunder' ? '??' : '?'}
              </span>
            </div>

            <div className="puzzle-played">
              Tahtada bu konum için en güçlü hamleyi oynayın.
            </div>
          </div>

          {status === 'correct' && (
            <div className="puzzle-feedback puzzle-feedback--correct" role="status">
              <strong>Doğru hamle: {current.bestMoveSan}</strong>
              {current.reason && <div style={{ marginTop: 4 }}>{current.reason}</div>}
              {current.pvSan.length > 0 && (
                <div className="puzzle-solution-line">
                  Devam: {current.pvSan.slice(0, 6).join(' ')}
                </div>
              )}
            </div>
          )}

          {status === 'revealed' && (
            <div className="puzzle-feedback puzzle-feedback--correct" role="status">
              <strong>En iyi hamle: {current.bestMoveSan}</strong>
              {current.reason && <div style={{ marginTop: 4 }}>{current.reason}</div>}
              {current.pvSan.length > 0 && (
                <div className="puzzle-solution-line">
                  Devam: {current.pvSan.slice(0, 6).join(' ')}
                </div>
              )}
            </div>
          )}

          {status === 'same_mistake' && (
            <div className="puzzle-feedback puzzle-feedback--same" role="alert">
              Maçta yapılan aynı hatayı ({current.san}) tekrarladınız. Başka bir hamle deneyin veya ipucu alın.
            </div>
          )}

          {status === 'wrong' && (
            <div className="puzzle-feedback puzzle-feedback--wrong" role="alert">
              Daha güçlü bir hamle bulunuyor. Tekrar deneyin veya ipucu alın.
            </div>
          )}

          <div className="puzzle-actions">
            {!isSolvedOrRevealed ? (
              <>
                <button
                  type="button"
                  className="key key--sm"
                  onClick={onToggleHint}
                >
                  {hintShown ? 'İpucunu Gizle' : 'İpucu'}
                </button>
                <button
                  type="button"
                  className="key key--sm"
                  onClick={onRevealSolution}
                >
                  Çözümü Göster
                </button>
              </>
            ) : (
              <button
                type="button"
                className="key key--sm"
                onClick={onRetry}
              >
                Tekrar Dene
              </button>
            )}

            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="key key--sm"
                onClick={onPrev}
                disabled={currentIndex === 0}
              >
                Önceki
              </button>
              <button
                type="button"
                className={`key key--sm ${isSolvedOrRevealed && currentIndex < puzzles.length - 1 ? 'key--primary' : ''}`}
                onClick={onNext}
                disabled={currentIndex >= puzzles.length - 1}
              >
                Sonraki
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
