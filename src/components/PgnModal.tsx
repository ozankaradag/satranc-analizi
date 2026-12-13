import React, { useEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { parsePgn, SAMPLE_GAMES, type ParsedGame } from '../engine/index.ts';

interface PgnModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGameLoaded: (game: ParsedGame) => void;
}

export const PgnModal: React.FC<PgnModalProps> = ({
  isOpen,
  onClose,
  onGameLoaded,
}) => {
  const [pgnText, setPgnText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const tryLoadPgn = (raw: string) => {
    try {
      const parsed = parsePgn(raw);
      setError(null);
      onGameLoaded(parsed);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'PGN okunamadı. Geçerli bir satranç oyunu yapıştırın.'
      );
    }
  };

  const handleFile = async (file?: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setPgnText(text);
      setError(null);
      tryLoadPgn(text);
    } catch {
      setError('Dosya okunurken bir hata oluştu.');
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pgn-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cut modal-dialog">
        <div className="modal-header">
          <h2 id="pgn-modal-title" className="modal-title">
            PGN Yükle
          </h2>
          <button
            type="button"
            className="key key--sm"
            onClick={onClose}
            aria-label="Kapat"
          >
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div
            className={`dropzone ${isDragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <div>
              <div className="dropzone-title">.pgn dosyasını buraya bırakın</div>
              <div className="dropzone-sub">veya bilgisayarınızdan dosya seçin</div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pgn,.txt,text/plain"
              style={{ display: 'none' }}
              onChange={(e) => {
                void handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="key key--sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} />
              Dosya Seç
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="pgn-paste-input" className="field-label">
              PGN metni
            </label>
            <textarea
              id="pgn-paste-input"
              className="pgn-textarea"
              value={pgnText}
              onChange={(e) => {
                setPgnText(e.target.value);
                if (error) setError(null);
              }}
              placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6..."
              spellCheck={false}
            />
          </div>

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="field-label">Örnek oyunlar</span>
            <div className="sample-grid">
              {SAMPLE_GAMES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="sample-btn"
                  onClick={() => tryLoadPgn(sample.pgn)}
                >
                  <span className="sample-title">{sample.title}</span>
                  <span className="sample-sub">{sample.subtitle}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="key" onClick={onClose}>
            Vazgeç
          </button>
          <button
            type="button"
            className="key key--primary"
            onClick={() => tryLoadPgn(pgnText)}
            disabled={!pgnText.trim()}
          >
            Oyunu Yükle
          </button>
        </div>
      </div>
    </div>
  );
};
