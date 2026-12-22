import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { Chess } from 'chess.js';
import { BarChart3, FileUp, X } from 'lucide-react';

interface ImportPanelProps {
  initialPgn?: string;
  initialError?: string | null;
  depth: number;
  minDepth: number;
  maxDepth: number;
  maxPlies: number;
  maxPgnChars?: number;
  onDepthChange: (depth: number) => void;
  onAnalyze: (pgn: string, depth: number) => void;
  onCancel?: () => void;
}

const DEPTH_OPTIONS = [
  { depth: 12, label: 'Nhanh' },
  { depth: 14, label: 'Cân bằng' },
  { depth: 16, label: 'Kỹ' },
  { depth: 18, label: 'Chuyên sâu' },
];

export function ImportPanel({
  initialPgn = '',
  initialError = null,
  depth,
  minDepth,
  maxDepth,
  maxPlies,
  maxPgnChars = 120_000,
  onDepthChange,
  onAnalyze,
  onCancel,
}: ImportPanelProps) {
  const [pgn, setPgn] = useState(initialPgn);
  const [error, setError] = useState<string | null>(initialError);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const depthOptions = DEPTH_OPTIONS.filter(
    (option) => option.depth >= minDepth && option.depth <= maxDepth,
  );

  function validateLocally(text: string): string | null {
    const trimmed = text.trim();
    if (!trimmed) return 'Hãy dán PGN hoặc chọn tệp .pgn.';
    if (trimmed.length > maxPgnChars) return 'PGN quá dài. Hãy dùng ván ngắn hơn.';
    try {
      const parsed = new Chess();
      parsed.loadPgn(trimmed);
      const count = parsed.history().length;
      if (count === 0) return 'PGN không có nước đi nào để phân tích.';
      if (count > maxPlies) {
        return `PGN có ${count} nước rưỡi, vượt giới hạn ${maxPlies} nước rưỡi mỗi ván.`;
      }
    } catch (caught) {
      const detail = caught instanceof Error ? caught.message.slice(0, 120) : '';
      return detail ? `PGN không hợp lệ: ${detail}` : 'PGN không hợp lệ hoặc có nước đi sai.';
    }
    return null;
  }

  function handleSubmit() {
    const message = validateLocally(pgn);
    if (message) {
      setError(message);
      return;
    }
    setError(null);
    onAnalyze(pgn.trim(), depth);
  }

  async function loadFile(file: File) {
    if (file.size > maxPgnChars * 2) {
      setError('Tệp PGN quá lớn.');
      return;
    }
    try {
      const text = await file.text();
      setPgn(text);
      setError(null);
    } catch {
      setError('Không đọc được tệp PGN.');
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void loadFile(file);
      return;
    }
    const text = event.dataTransfer.getData('text/plain');
    if (text) {
      setPgn(text);
      setError(null);
    }
  }

  return (
    <aside className="panel import-panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Phân tích PGN</p>
          <h2>Ván đấu của bạn</h2>
        </div>
        {onCancel && (
          <button type="button" className="icon-btn" aria-label="Quay lại" title="Quay lại" onClick={onCancel}>
            <X size={20} strokeWidth={2.2} />
          </button>
        )}
      </div>

      <div
        className={`pgn-drop ${dragging ? 'is-dragover' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setDragging(false);
        }}
        onDrop={handleDrop}
      >
        <textarea
          value={pgn}
          onChange={(event) => {
            setPgn(event.target.value);
            setError(null);
          }}
          placeholder={'Dán PGN vào đây…\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'}
          spellCheck={false}
          aria-label="Nội dung PGN"
        />
        {dragging && (
          <div className="pgn-drop-overlay">
            <FileUp size={24} strokeWidth={2.2} />
            <span>Thả tệp .pgn để tải lên</span>
          </div>
        )}
      </div>

      <div className="import-file-row">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fileInputRef.current?.click()}
        >
          <FileUp size={16} strokeWidth={2.2} />
          Chọn tệp .pgn
        </button>
        <span className="muted-small">hoặc kéo thả vào khung</span>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pgn,.txt,text/plain,application/x-chess-pgn"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void loadFile(file);
            event.target.value = '';
          }}
        />
      </div>

      <div className="depth-row">
        <span className="field-label">Độ sâu Stockfish</span>
        <div className="segmented mini" role="radiogroup" aria-label="Độ sâu phân tích">
          {depthOptions.map((option) => (
            <button
              key={option.depth}
              type="button"
              role="radio"
              aria-checked={depth === option.depth}
              className={depth === option.depth ? 'is-active' : ''}
              onClick={() => onDepthChange(option.depth)}
              title={`Độ sâu ${option.depth}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <button type="button" className="btn btn-primary btn-block" onClick={handleSubmit}>
        <BarChart3 size={18} strokeWidth={2.3} />
        Phân tích bằng Stockfish
      </button>
    </aside>
  );
}
