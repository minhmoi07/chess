import { useCallback, useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Header } from './components/Header';
import { PlayView } from './components/PlayView';
import { ReviewView } from './components/ReviewView';
import { SettingsModal } from './components/SettingsModal';
import { useEngine } from './hooks/useEngine';
import { useHealth } from './hooks/useHealth';
import { useReview } from './hooks/useReview';
import {
  clearLlmSettings,
  isLlmConfigured,
  loadLlmSettings,
  saveLlmSettings,
} from './lib/llm';
import type { GameResult, LlmSettings, PlayLevel, PlayPreferences } from './lib/types';

type View = 'play' | 'review';

const PREFS_KEY = 'co-vua.prefs.v1';

const DEFAULT_PREFS: PlayPreferences = {
  side: 'white',
  level: 2,
  reviewDepth: 14,
  showArrow: true,
  animatePieces: true,
  animationMs: 200,
  replaySpeed: 1,
};

const REPLAY_SPEEDS = [0.5, 1, 1.5, 2];

const FALLBACK_LEVELS: PlayLevel[] = [
  { level: 1, label: 'Mới chơi', depth: 3, movetimeMs: 120 },
  { level: 2, label: 'Cơ bản', depth: 5, movetimeMs: 200 },
  { level: 3, label: 'Trung bình', depth: 7, movetimeMs: 300 },
  { level: 4, label: 'Khá', depth: 10, movetimeMs: 450 },
  { level: 5, label: 'Mạnh', depth: 14, movetimeMs: 650 },
  { level: 6, label: 'Rất mạnh', depth: 18, movetimeMs: 900 },
];

const FALLBACK_LIMITS = { minDepth: 12, maxDepth: 16, maxPlies: 200 };

function loadPreferences(): PlayPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PREFS };
    const record = parsed as Record<string, unknown>;
    const side =
      record.side === 'white' || record.side === 'black' || record.side === 'random'
        ? record.side
        : DEFAULT_PREFS.side;
    const level =
      typeof record.level === 'number' && record.level >= 1 && record.level <= 6
        ? Math.round(record.level)
        : DEFAULT_PREFS.level;
    const reviewDepth =
      typeof record.reviewDepth === 'number' && record.reviewDepth >= 10 && record.reviewDepth <= 20
        ? Math.round(record.reviewDepth)
        : DEFAULT_PREFS.reviewDepth;
    const showArrow =
      typeof record.showArrow === 'boolean' ? record.showArrow : DEFAULT_PREFS.showArrow;
    const animatePieces =
      typeof record.animatePieces === 'boolean' ? record.animatePieces : DEFAULT_PREFS.animatePieces;
    const animationMs =
      typeof record.animationMs === 'number' &&
      Number.isFinite(record.animationMs) &&
      record.animationMs >= 180 &&
      record.animationMs <= 220
        ? Math.round(record.animationMs)
        : DEFAULT_PREFS.animationMs;
    const replaySpeed =
      typeof record.replaySpeed === 'number' && REPLAY_SPEEDS.includes(record.replaySpeed)
        ? record.replaySpeed
        : DEFAULT_PREFS.replaySpeed;
    return { side, level, reviewDepth, showArrow, animatePieces, animationMs, replaySpeed };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePreferences(preferences: PlayPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(preferences));
  } catch {
    // ignore storage failures
  }
}

export default function App() {
  const { client: engine, status: engineStatus } = useEngine();
  const { health } = useHealth();
  const review = useReview(engine);

  const [view, setView] = useState<View>('play');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [llmSettings, setLlmSettings] = useState<LlmSettings>(() => loadLlmSettings());
  const [preferences, setPreferences] = useState<PlayPreferences>(() => loadPreferences());

  useEffect(() => {
    savePreferences(preferences);
  }, [preferences]);

  const levels =
    health && health.levels.length > 0
      ? health.levels
      : FALLBACK_LEVELS;

  const limits = health
    ? {
        minDepth: health.limits.reviewMinDepth,
        maxDepth: health.limits.reviewMaxDepth,
        maxPlies: health.limits.maxReviewPlies,
      }
    : FALLBACK_LIMITS;

  const effectiveReviewDepth = Math.max(
    limits.minDepth,
    Math.min(limits.maxDepth, preferences.reviewDepth),
  );

  const handlePlayPreferences = useCallback(
    (next: Pick<PlayPreferences, 'side' | 'level'>) => {
      setPreferences((current) => ({ ...current, ...next }));
    },
    [],
  );

  const handleReviewDepth = useCallback((depth: number) => {
    setPreferences((current) => ({ ...current, reviewDepth: depth }));
  }, []);

  const handlePreferencesChange = useCallback((partial: Partial<PlayPreferences>) => {
    setPreferences((current) => ({ ...current, ...partial }));
  }, []);

  const handleGameFinished = useCallback(
    (pgn: string, info: { playerColor: 'w' | 'b'; result: GameResult }) => {
      void info.result;
      review.startReview(pgn, effectiveReviewDepth, {
        orientation: info.playerColor === 'w' ? 'white' : 'black',
      });
      setView('review');
    },
    [effectiveReviewDepth, review],
  );

  const handleSaveSettings = useCallback((next: LlmSettings) => {
    setLlmSettings(next);
    saveLlmSettings(next);
    setSettingsOpen(false);
  }, []);

  const handleClearSettings = useCallback(() => {
    const empty: LlmSettings = { endpoint: '', model: '', apiKey: '' };
    setLlmSettings(empty);
    clearLlmSettings();
  }, []);

  const engineName = health?.engine.name || 'Stockfish';
  const engineMissing = Boolean(health && !health.engine.available);
  const llmConfigured = isLlmConfigured(llmSettings);

  return (
    <div className="app-shell">
      <Header
        view={view}
        onViewChange={setView}
        engineStatus={engineStatus}
        engineName={engineName}
        llmConfigured={llmConfigured}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {engineMissing && (
        <div className="banner-warn" role="alert">
          <TriangleAlert size={17} strokeWidth={2.3} aria-hidden="true" />
          <span>
            Stockfish chưa sẵn sàng trên máy chủ. Chạy <code>npm run install:engine</code> rồi
            khởi động lại server.
          </span>
        </div>
      )}

      <main className="main-area">
        <PlayView
          active={view === 'play'}
          engine={engine}
          levels={levels}
          preferences={{ side: preferences.side, level: preferences.level }}
          onPreferencesChange={handlePlayPreferences}
          animatePieces={preferences.animatePieces}
          animationMs={preferences.animationMs}
          onGameFinished={handleGameFinished}
        />
        <ReviewView
          active={view === 'review'}
          engine={engine}
          review={review}
          engineName={engineName}
          reviewDepth={effectiveReviewDepth}
          onReviewDepthChange={handleReviewDepth}
          limits={limits}
          llmSettings={llmSettings}
          onOpenSettings={() => setSettingsOpen(true)}
          boardPreferences={preferences}
          onBoardPreferencesChange={handlePreferencesChange}
        />
      </main>

      <footer className="app-foot">
        Stockfish · WintrChess (AGPL-3.0) · Staunty (CC BY-NC-SA 4.0) · Nunito (OFL) ·{
          ' '
        }
        <a href="https://github.com/minhmoi07/chess" target="_blank" rel="noreferrer noopener">
          Mã nguồn
        </a>
      </footer>

      {settingsOpen && (
        <SettingsModal
          settings={llmSettings}
          engineName={engineName}
          boardPreferences={preferences}
          onBoardPreferencesChange={handlePreferencesChange}
          onSave={handleSaveSettings}
          onClear={handleClearSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
