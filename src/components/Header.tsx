import { BarChart3, Settings, Swords } from 'lucide-react';
import type { EngineStatus } from '../lib/engineClient';

interface HeaderProps {
  view: 'play' | 'review';
  onViewChange: (view: 'play' | 'review') => void;
  engineStatus: EngineStatus;
  engineName: string;
  llmConfigured: boolean;
  onOpenSettings: () => void;
}

export function Header({
  view,
  onViewChange,
  engineStatus,
  engineName,
  llmConfigured,
  onOpenSettings,
}: HeaderProps) {
  const engineLabel =
    engineStatus === 'online'
      ? engineName
      : engineStatus === 'connecting'
        ? 'Đang kết nối'
        : 'Mất kết nối';

  return (
    <header className="topbar">
      <div className="brand" aria-label="Học Cờ">
        <span className="brand-mark">
          <img src="/pieces/staunty/wN.svg" alt="" draggable={false} />
        </span>
        <span className="brand-name">Học Cờ</span>
      </div>

      <nav className="mode-switch" aria-label="Chế độ">
        <button
          type="button"
          className={view === 'play' ? 'is-active' : ''}
          aria-pressed={view === 'play'}
          onClick={() => onViewChange('play')}
        >
          <Swords size={18} strokeWidth={2.2} />
          <span>Chơi</span>
        </button>
        <button
          type="button"
          className={view === 'review' ? 'is-active' : ''}
          aria-pressed={view === 'review'}
          onClick={() => onViewChange('review')}
        >
          <BarChart3 size={18} strokeWidth={2.2} />
          <span>Phân tích</span>
        </button>
      </nav>

      <div className="topbar-actions">
        <div className={`engine-pill status-${engineStatus}`} title={`Stockfish: ${engineLabel}`}>
          <span className="status-dot" aria-hidden="true" />
          <span className="engine-label">{engineLabel}</span>
        </div>
        <button
          type="button"
          className="icon-btn settings-btn"
          aria-label="Cài đặt AI"
          title="Cài đặt AI"
          onClick={onOpenSettings}
        >
          <Settings size={20} strokeWidth={2.1} />
          {!llmConfigured && <span className="settings-dot" aria-hidden="true" />}
        </button>
      </div>
    </header>
  );
}
