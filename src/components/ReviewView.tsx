import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowDownUp,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  GitBranch,
  LoaderCircle,
  MoveUpRight,
  Pause,
  Play,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { ChessBoard, EvalBar } from './ChessBoard';
import { ClassIcon } from './ClassBadge';
import {
  EmptyCoachCard,
  ExploreCoachCard,
  MoveCoachCard,
  PendingCoachCard,
} from './CoachCard';
import type { ExplanationState } from './CoachCard';
import { EvalChart } from './EvalChart';
import { ImportPanel } from './ImportPanel';
import { MoveList } from './MoveList';
import type { MoveListItem } from './MoveList';
import { buildCoachMessages } from '../lib/coach';
import {
  CLASSIFICATION_DESCRIPTIONS,
  CLASSIFICATION_LABELS,
  CLASSIFICATION_ORDER,
  formatPercent,
  formatResultLabel,
} from '../lib/format';
import { isAbort } from '../lib/engineClient';
import type { EngineClient } from '../lib/engineClient';
import {
  LlmRequestError,
  callCoachLlm,
  isAbortError,
  isLlmConfigured,
} from '../lib/llm';
import type { ReviewController } from '../hooks/useReview';
import type {
  BoardMoveInput,
  BoardPreferences,
  Classification,
  EngineLine,
  EngineScore,
  LlmSettings,
  Orientation,
  ReviewSummary,
  ReviewedMove,
} from '../lib/types';

const START_FEN = new Chess().fen();
const REPLAY_SPEEDS = [0.5, 1, 1.5, 2];

interface ExploreState {
  basePly: number;
  startFen: string;
  fen: string;
  moves: Array<{ san: string; uci: string; from: string; to: string }>;
  lastMove: { from: string; to: string } | null;
}

interface LiveState {
  lines: EngineLine[];
  depth: number;
  loading: boolean;
  error: string | null;
}

interface ReviewViewProps {
  active: boolean;
  engine: EngineClient;
  review: ReviewController;
  engineName: string;
  reviewDepth: number;
  onReviewDepthChange: (depth: number) => void;
  limits: { minDepth: number; maxDepth: number; maxPlies: number };
  llmSettings: LlmSettings;
  onOpenSettings: () => void;
  boardPreferences: BoardPreferences;
  onBoardPreferencesChange: (preferences: Partial<BoardPreferences>) => void;
}

function negateScore(score: EngineScore): EngineScore {
  return { type: score.type, value: -score.value };
}

function uciToArrow(uci: string | null | undefined): { from: string; to: string } | null {
  if (!uci || uci.length < 4) return null;
  return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}

/** Convert live engine lines (side-to-move POV) into White's point of view. */
function linesFromWhite(lines: EngineLine[], sideToMove: 'w' | 'b'): EngineLine[] {
  if (sideToMove === 'w') return lines;
  return lines.map((line) => ({ ...line, score: negateScore(line.score) }));
}

function SummaryCard({ summary }: { summary: ReviewSummary }) {
  const sides: Array<{ key: 'white' | 'black'; label: string; king: string }> = [
    { key: 'white', label: 'Trắng', king: '/pieces/staunty/wK.svg' },
    { key: 'black', label: 'Đen', king: '/pieces/staunty/bK.svg' },
  ];

  return (
    <div className="summary-card">
      <div className="summary-head">
        <p className="summary-caption" title={summary.accuracyNote}>
          Độ chính xác
        </p>
        <span className="summary-hint" title={summary.accuracyNote}>
          mô hình điểm kỳ vọng
        </span>
      </div>
      <div className="accuracy-grid">
        {sides.map((side) => {
          const breakdown = summary.accuracyBreakdown?.[side.key] ?? null;
          return (
            <div className="accuracy-tile" key={side.key}>
              <div className="accuracy-top">
                <span className="accuracy-side">
                  <img src={side.king} alt="" draggable={false} />
                  {side.label}
                </span>
                <span className="accuracy-value">{formatPercent(summary.accuracy[side.key])}</span>
              </div>
              {breakdown ? (
                <div
                  className="accuracy-breakdown"
                  title="Trung bình có trọng số theo biến động thế cờ (TB) và trung bình điều hòa (ĐH); điểm ván là trung bình cộng của hai giá trị."
                >
                  <span>TB {breakdown.weighted.toFixed(1)}%</span>
                  <span>ĐH {breakdown.harmonic.toFixed(1)}%</span>
                </div>
              ) : (
                <span className="accuracy-breakdown is-empty">Chưa đủ dữ liệu</span>
              )}
            </div>
          );
        })}
      </div>
      <p className="summary-formula" title={summary.accuracyNote}>
        Điểm ván = trung bình của trung bình có trọng số theo biến động và trung bình điều hòa.
        Nước tốt nhất của Stockfish được chuẩn hóa 100%.
      </p>

      <div className="counts-section">
        <p className="summary-caption">Phân loại nước đi</p>
        <div className="counts-grid">
          {sides.map((side) => {
            const counts = summary.counts[side.key];
            return (
              <div className="counts-card" key={side.key}>
                <div className="counts-side-head">
                  <img src={side.king} alt="" draggable={false} />
                  <span>{side.label}</span>
                </div>
                <div className="counts-rows">
                  {CLASSIFICATION_ORDER.map((key) => {
                    const count = counts[key] ?? 0;
                    return (
                      <span
                        key={key}
                        className={`count-row class-${key} ${count === 0 ? 'is-zero' : ''}`}
                        title={`${side.label}: ${count} nước · ${CLASSIFICATION_LABELS[key]} — ${CLASSIFICATION_DESCRIPTIONS[key]}`}
                        aria-label={`${side.label}, ${CLASSIFICATION_LABELS[key]}: ${count}`}
                      >
                        <span className="count-icon" aria-hidden="true">
                          <ClassIcon classification={key} size={12} strokeWidth={2.8} />
                        </span>
                        <span className="count-label">{CLASSIFICATION_LABELS[key]}</span>
                        <span className="count-value">{count}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ReviewView({
  active,
  engine,
  review,
  engineName,
  reviewDepth,
  onReviewDepthChange,
  limits,
  llmSettings,
  onOpenSettings,
  boardPreferences,
  onBoardPreferencesChange,
}: ReviewViewProps) {
  const { session } = review;
  const stepNext = review.stepNext;
  const [explore, setExplore] = useState<ExploreState | null>(null);
  const [live, setLive] = useState<LiveState | null>(null);
  const [explanations, setExplanations] = useState<Record<number, ExplanationState>>({});
  const [importOrientation, setImportOrientation] = useState<Orientation>('white');
  const [replaying, setReplaying] = useState(false);
  const llmAbortRef = useRef<Map<number, AbortController>>(new Map());

  const { showArrow, animatePieces, animationMs, replaySpeed } = boardPreferences;
  const sessionId = session?.id ?? null;

  useEffect(() => {
    for (const controller of llmAbortRef.current.values()) controller.abort();
    llmAbortRef.current.clear();
    setExplanations({});
    setExplore(null);
    setLive(null);
    setReplaying(false);
  }, [sessionId]);

  useEffect(() => {
    return () => {
      for (const controller of llmAbortRef.current.values()) controller.abort();
      llmAbortRef.current.clear();
    };
  }, []);

  const game = session?.game ?? null;
  const moves = game?.moves ?? [];
  const selectedPly = session?.selectedPly ?? 0;
  const totalPlies = moves.length;
  const selectedMeta = selectedPly > 0 ? moves[selectedPly - 1] ?? null : null;
  const reviewedMove = session?.reviewed[selectedPly];
  const showImport =
    !session || session.importOpen || (session.status === 'error' && !session.game);

  const baseFen = selectedMeta ? selectedMeta.afterFen : game?.startFen ?? START_FEN;
  const originalLastMove = selectedMeta ? { from: selectedMeta.from, to: selectedMeta.to } : null;
  const boardFen = explore ? explore.fen : baseFen;
  const boardLastMove = explore ? explore.lastMove ?? originalLastMove : originalLastMove;
  const orientation: Orientation = showImport
    ? importOrientation
    : session?.orientation ?? 'white';

  const exploreChess = useMemo(() => {
    if (!explore) return null;
    try {
      return new Chess(explore.fen);
    } catch {
      return null;
    }
  }, [explore]);

  const exploreSide = exploreChess?.turn() ?? 'w';
  const exploreTerminalText = useMemo(() => {
    if (!exploreChess || !exploreChess.isGameOver()) return null;
    if (exploreChess.isCheckmate()) {
      return `Chiếu hết · ${exploreChess.turn() === 'w' ? 'Đen' : 'Trắng'} thắng`;
    }
    return 'Thế cờ hòa · không còn nước đi hợp lệ';
  }, [exploreChess]);

  const exploreActive = active && Boolean(explore) && !showImport;

  useEffect(() => {
    if (!exploreActive || !explore) return;
    let parsed: Chess;
    try {
      parsed = new Chess(explore.fen);
    } catch {
      return;
    }
    if (parsed.isGameOver()) {
      setLive({ lines: [], depth: 0, loading: false, error: null });
      return;
    }

    const side = parsed.turn();
    const controller = new AbortController();
    setLive({ lines: [], depth: 0, loading: true, error: null });

    engine
      .analyze(
        explore.fen,
        { depth: 18, multipv: 3, movetimeMs: 1200 },
        (update) => {
          if (controller.signal.aborted) return;
          setLive({
            lines: linesFromWhite(update.lines, side),
            depth: update.depth,
            loading: true,
            error: null,
          });
        },
        controller.signal,
      )
      .then((result) => {
        if (controller.signal.aborted) return;
        setLive({
          lines: linesFromWhite(result.lines, side),
          depth: result.depth,
          loading: false,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (isAbort(error) || controller.signal.aborted) return;
        setLive({
          lines: [],
          depth: 0,
          loading: false,
          error:
            error instanceof Error ? error.message : 'Không phân tích được thế cờ này.',
        });
      });

    return () => {
      controller.abort();
    };
  }, [engine, explore, exploreActive]);

  // ----- Auto replay -----
  useEffect(() => {
    if (!replaying || !active || showImport || explore || !game) return;
    if (selectedPly >= totalPlies) {
      setReplaying(false);
      return;
    }
    const speed = Math.max(0.5, Math.min(2, Number(replaySpeed) || 1));
    const delay = Math.round(1150 / speed);
    const timer = window.setTimeout(() => {
      stepNext();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [replaying, active, showImport, explore, game, selectedPly, totalPlies, replaySpeed, stepNext]);

  const listMoves: MoveListItem[] = useMemo(
    () =>
      moves.map((move) => ({
        ply: move.ply,
        moveNumber: move.moveNumber,
        color: move.color,
        san: move.san,
        classification: session?.reviewed[move.ply]?.classification ?? null,
      })),
    [moves, session?.reviewed],
  );

  const reviewedCount = session ? Object.keys(session.reviewed).length : 0;

  let barScore: EngineScore | null = null;
  if (explore) {
    barScore = live?.lines[0]?.score ?? null;
  } else if (session) {
    if (selectedPly === 0) {
      barScore = session.reviewed[1]?.evalWhiteBefore ?? null;
    } else {
      barScore = reviewedMove?.evalWhiteAfter ?? null;
    }
  }
  const showEvalBar = !showImport && Boolean(game || explore);

  function clearExplore() {
    setExplore(null);
    setLive(null);
  }

  function handleSelectPly(ply: number) {
    setReplaying(false);
    clearExplore();
    review.selectPly(ply);
  }

  function handleExitExplore() {
    setReplaying(false);
    clearExplore();
  }

  function popExploreMove() {
    if (!explore) return;
    const remaining = explore.moves.slice(0, -1);
    if (remaining.length === 0) {
      clearExplore();
      return;
    }
    try {
      const chess = new Chess(explore.startFen);
      for (const move of remaining) chess.move(move.san);
      const last = remaining[remaining.length - 1];
      setExplore({
        ...explore,
        fen: chess.fen(),
        moves: remaining,
        lastMove: { from: last.from, to: last.to },
      });
    } catch {
      clearExplore();
    }
  }

  function handlePrev() {
    if (showImport) return;
    setReplaying(false);
    if (explore) {
      popExploreMove();
      return;
    }
    review.stepPrev();
  }

  function handleNext() {
    if (showImport || explore) return;
    setReplaying(false);
    review.stepNext();
  }

  function handleFirst() {
    if (showImport) return;
    setReplaying(false);
    clearExplore();
    review.goFirst();
  }

  function handleLast() {
    if (showImport || explore) return;
    setReplaying(false);
    clearExplore();
    review.goLast();
  }

  function handleReplayToggle() {
    if (showImport || explore || !game) return;
    if (replaying) {
      setReplaying(false);
      return;
    }
    if (selectedPly >= totalPlies) review.goFirst();
    setReplaying(true);
  }

  function handleFlip() {
    if (showImport) setImportOrientation((value) => (value === 'white' ? 'black' : 'white'));
    else review.flip();
  }

  function handleBoardMove(input: BoardMoveInput) {
    if (!game || showImport) return;
    const fromFen = explore ? explore.fen : baseFen;
    let chess: Chess;
    let moved;
    try {
      chess = new Chess(fromFen);
      moved = chess.move({ from: input.from, to: input.to, promotion: input.promotion });
    } catch {
      return;
    }
    setReplaying(false);
    const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;
    const record = { san: moved.san, uci, from: moved.from, to: moved.to };

    if (explore) {
      setExplore({
        ...explore,
        fen: chess.fen(),
        moves: [...explore.moves, record],
        lastMove: { from: moved.from, to: moved.to },
      });
      return;
    }

    const nextOriginal = moves[selectedPly];
    if (nextOriginal && nextOriginal.uci === uci) {
      review.selectPly(selectedPly + 1);
      return;
    }

    setLive(null);
    setExplore({
      basePly: selectedPly,
      startFen: baseFen,
      fen: chess.fen(),
      moves: [record],
      lastMove: { from: moved.from, to: moved.to },
    });
  }

  function handleOpenImport() {
    setReplaying(false);
    clearExplore();
    review.openImport();
  }

  function handleExplain(move: ReviewedMove) {
    if (!session?.game) return;
    if (!isLlmConfigured(llmSettings)) {
      onOpenSettings();
      return;
    }
    const ply = move.ply;
    llmAbortRef.current.get(ply)?.abort();
    const controller = new AbortController();
    llmAbortRef.current.set(ply, controller);

    setExplanations((current) => ({ ...current, [ply]: { status: 'loading' } }));
    const messages = buildCoachMessages({
      move,
      game: session.game,
      engineName: session.engine?.name || engineName,
    });

    callCoachLlm(
      llmSettings,
      [
        { role: 'system', content: messages.system },
        { role: 'user', content: messages.user },
      ],
      controller.signal,
    )
      .then((text) => {
        if (controller.signal.aborted) return;
        llmAbortRef.current.delete(ply);
        setExplanations((current) => ({ ...current, [ply]: { status: 'done', text } }));
      })
      .catch((error: unknown) => {
        if (isAbortError(error) || controller.signal.aborted) return;
        llmAbortRef.current.delete(ply);
        const needsSettings =
          error instanceof LlmRequestError &&
          (error.code === 'CONFIG' ||
            error.code === 'INVALID_ENDPOINT' ||
            error.status === 401 ||
            error.status === 403 ||
            error.status === 404);
        setExplanations((current) => ({
          ...current,
          [ply]: {
            status: 'error',
            error: error instanceof Error ? error.message : 'Không gọi được AI.',
            needsSettings,
          },
        }));
      });
  }

  useEffect(() => {
    if (!active || showImport || !game) return;

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('.modal-backdrop')) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNext();
      } else if (event.key === 'Home') {
        event.preventDefault();
        handleFirst();
      } else if (event.key === 'End') {
        event.preventDefault();
        handleLast();
      } else if (event.key === ' ') {
        if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
        event.preventDefault();
        handleReplayToggle();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const resultTitle = game
    ? game.result === '*'
      ? 'Ván chưa kết thúc'
      : formatResultLabel(game.result)
    : 'Đang tải ván...';

  const llmConfigured = isLlmConfigured(llmSettings);

  // Green arrow: in explore mode it is Stockfish's top live move; in review it is
  // the move Stockfish suggested instead of the played one for the selected ply.
  const boardArrow = showImport
    ? null
    : explore
      ? uciToArrow(live?.lines[0]?.pvUci[0])
      : uciToArrow(reviewedMove?.bestUci);
  const arrowCaption = showImport || !boardArrow
    ? null
    : explore
      ? 'nước tốt nhất của Stockfish cho thế cờ đang thử'
      : reviewedMove && !reviewedMove.isBest && reviewedMove.bestSan
        ? `Stockfish đề xuất ${reviewedMove.bestSan} thay cho ${reviewedMove.san}`
        : 'nước đã đi trùng nước tốt nhất của Stockfish';
  const boardMark: Classification | null =
    !showImport && !explore && reviewedMove ? reviewedMove.classification : null;
  const selectedMoveLabel = selectedMeta
    ? `${selectedMeta.moveNumber}${selectedMeta.color === 'w' ? '.' : '...'} ${selectedMeta.san}`
    : '';

  return (
    <section className={active ? 'view' : 'view is-hidden'} aria-hidden={!active}>
      <div className="workspace">
        <div className="board-column">
          <div className={`board-frame ${showEvalBar ? 'with-eval' : ''}`}>
            {showEvalBar && <EvalBar score={barScore} orientation={orientation} />}
            <ChessBoard
              fen={showImport ? START_FEN : boardFen}
              orientation={orientation}
              interactive={active && !showImport && Boolean(game)}
              lastMove={showImport ? null : boardLastMove}
              arrow={boardArrow}
              showArrow={showArrow}
              animatePieces={animatePieces}
              animationMs={animationMs}
              mark={boardMark}
              onMove={handleBoardMove}
              boardLabel="Bàn cờ phân tích"
            />
          </div>

          <div className="board-toolbar review-toolbar">
            {showImport ? (
              <button
                type="button"
                className="tool-btn"
                title="Lật bàn cờ"
                aria-label="Lật bàn cờ"
                onClick={handleFlip}
              >
                <ArrowDownUp size={18} strokeWidth={2.3} />
              </button>
            ) : explore ? (
              <>
                <span className="explore-pill">
                  <GitBranch size={15} strokeWidth={2.3} />
                  Đang thử biến
                </span>
                <div className="toolbar-cluster">
                  <button type="button" className="tool-btn tool-btn-wide" onClick={handleExitExplore}>
                    <Undo2 size={17} strokeWidth={2.2} />
                    Quay lại ván
                  </button>
                  <button
                    type="button"
                    className={`tool-btn tool-toggle ${showArrow ? 'is-active' : ''}`}
                    title={showArrow ? 'Ẩn mũi tên gợi ý' : 'Hiện mũi tên gợi ý'}
                    aria-label={showArrow ? 'Ẩn mũi tên gợi ý' : 'Hiện mũi tên gợi ý'}
                    aria-pressed={showArrow}
                    onClick={() => onBoardPreferencesChange({ showArrow: !showArrow })}
                  >
                    <MoveUpRight size={18} strokeWidth={2.3} />
                  </button>
                  <button
                    type="button"
                    className="tool-btn"
                    title="Lật bàn cờ"
                    aria-label="Lật bàn cờ"
                    onClick={handleFlip}
                  >
                    <ArrowDownUp size={18} strokeWidth={2.3} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="tool-group" role="group" aria-label="Điều hướng nước đi">
                  <button
                    type="button"
                    className="tool-btn"
                    title="Nước đầu"
                    aria-label="Nước đầu"
                    disabled={!game || selectedPly === 0}
                    onClick={handleFirst}
                  >
                    <ChevronFirst size={20} strokeWidth={2.2} />
                  </button>
                  <button
                    type="button"
                    className="tool-btn"
                    title="Nước trước"
                    aria-label="Nước trước"
                    disabled={!game || selectedPly === 0}
                    onClick={handlePrev}
                  >
                    <ChevronLeft size={20} strokeWidth={2.2} />
                  </button>
                  <button
                    type="button"
                    className="tool-btn"
                    title="Nước sau"
                    aria-label="Nước sau"
                    disabled={!game || selectedPly >= totalPlies}
                    onClick={handleNext}
                  >
                    <ChevronRight size={20} strokeWidth={2.2} />
                  </button>
                  <button
                    type="button"
                    className="tool-btn"
                    title="Nước cuối"
                    aria-label="Nước cuối"
                    disabled={!game || selectedPly >= totalPlies}
                    onClick={handleLast}
                  >
                    <ChevronLast size={20} strokeWidth={2.2} />
                  </button>
                </div>

                <span className="ply-counter" aria-label="Vị trí hiện tại">
                  {selectedPly}/{totalPlies}
                </span>

                <div className="toolbar-cluster">
                  <div className="tool-group" role="group" aria-label="Phát lại tự động">
                    <button
                      type="button"
                      className={`tool-btn ${replaying ? 'is-active' : ''}`}
                      title={replaying ? 'Tạm dừng phát lại (Space)' : 'Tự động phát lại (Space)'}
                      aria-label={replaying ? 'Tạm dừng phát lại' : 'Tự động phát lại'}
                      aria-pressed={replaying}
                      disabled={!game || totalPlies === 0}
                      onClick={handleReplayToggle}
                    >
                      {replaying ? (
                        <Pause size={17} strokeWidth={2.4} />
                      ) : (
                        <Play size={17} strokeWidth={2.4} />
                      )}
                    </button>
                    <select
                      className="speed-select"
                      aria-label="Tốc độ phát lại"
                      title="Tốc độ phát lại"
                      value={replaySpeed}
                      onChange={(event) =>
                        onBoardPreferencesChange({ replaySpeed: Number(event.target.value) })
                      }
                    >
                      {REPLAY_SPEEDS.map((speed) => (
                        <option key={speed} value={speed}>
                          {speed}×
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className={`tool-btn tool-toggle ${showArrow ? 'is-active' : ''}`}
                    title={showArrow ? 'Ẩn mũi tên gợi ý' : 'Hiện mũi tên gợi ý'}
                    aria-label={showArrow ? 'Ẩn mũi tên gợi ý' : 'Hiện mũi tên gợi ý'}
                    aria-pressed={showArrow}
                    onClick={() => onBoardPreferencesChange({ showArrow: !showArrow })}
                  >
                    <MoveUpRight size={18} strokeWidth={2.3} />
                  </button>
                  <button
                    type="button"
                    className="tool-btn"
                    title="Lật bàn cờ"
                    aria-label="Lật bàn cờ"
                    onClick={handleFlip}
                  >
                    <ArrowDownUp size={18} strokeWidth={2.3} />
                  </button>
                </div>
              </>
            )}
          </div>

          {showArrow && arrowCaption && (
            <p className="board-arrow-caption">
              <MoveUpRight size={14} strokeWidth={2.6} aria-hidden="true" />
              Mũi tên xanh: {arrowCaption}
            </p>
          )}
        </div>

        {showImport ? (
          <ImportPanel
            key={session && !session.game ? `import-error-${session.id}` : 'import-fresh'}
            initialPgn={session && !session.game ? session.pgn : ''}
            initialError={session && !session.game ? session.error : null}
            depth={reviewDepth}
            minDepth={limits.minDepth}
            maxDepth={limits.maxDepth}
            maxPlies={limits.maxPlies}
            onDepthChange={onReviewDepthChange}
            onAnalyze={(pgn, depth) => review.startReview(pgn, depth, { orientation: 'white' })}
            onCancel={session?.game ? review.closeImport : undefined}
          />
        ) : (
          <aside className="panel review-panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">Phân tích Stockfish</p>
                <h2>{resultTitle}</h2>
                {session?.game && (
                  <p className="review-engine-line">
                    {session.engine?.name || engineName} · độ sâu {session.depth}
                    {session.engine?.nnue ? ` · NNUE ${session.engine.nnue}` : ''}
                    {session.engine?.classifier ? ` · ${session.engine.classifier}` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                title="Phân tích PGN khác"
                aria-label="Phân tích PGN khác"
                onClick={handleOpenImport}
              >
                <FilePlus2 size={20} strokeWidth={2.1} />
              </button>
            </div>

            {session?.status === 'error' && session.error && (
              <div className="review-error" role="alert">
                <p>{session.error}</p>
                <button type="button" className="inline-action" onClick={review.retry}>
                  <RefreshCw size={14} strokeWidth={2.3} />
                  Thử lại
                </button>
              </div>
            )}

            {session?.summary ? (
              <SummaryCard summary={session.summary} />
            ) : session?.game && session.status === 'running' ? (
              <div className="progress-card" role="status">
                <div className="progress-head">
                  <LoaderCircle size={17} className="spin" aria-hidden="true" />
                  <span>Stockfish đang phân tích</span>
                  <span className="progress-count">
                    {reviewedCount}/{totalPlies}
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${totalPlies > 0 ? Math.min(100, (reviewedCount / totalPlies) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ) : !game && session?.status === 'running' ? (
              <div className="progress-card" role="status">
                <div className="progress-head">
                  <LoaderCircle size={17} className="spin" aria-hidden="true" />
                  <span>Đang chuẩn bị bàn cờ...</span>
                </div>
              </div>
            ) : null}

            {game && (
              <>
                {totalPlies > 0 && (
                  <div className="chart-card">
                    <EvalChart
                      moves={moves}
                      reviewed={session?.reviewed ?? {}}
                      selectedPly={selectedPly}
                      onSelectPly={handleSelectPly}
                      inProgress={session?.status === 'running'}
                    />
                  </div>
                )}

                <div className="moves-card">
                  <MoveList
                    moves={listMoves}
                    selectedPly={selectedPly}
                    onSelect={handleSelectPly}
                    clickable
                    autoScroll={active && !explore}
                    emptyText="PGN không có nước đi."
                  />
                </div>

                {explore ? (
                  <ExploreCoachCard
                    lines={live?.lines ?? []}
                    loading={live?.loading ?? true}
                    error={live?.error ?? null}
                    depth={live?.depth ?? 0}
                    terminalText={exploreTerminalText}
                    sideToMove={exploreSide}
                  />
                ) : selectedPly === 0 ? (
                  <EmptyCoachCard />
                ) : reviewedMove ? (
                  <MoveCoachCard
                    move={reviewedMove}
                    explanation={explanations[selectedPly]}
                    llmConfigured={llmConfigured}
                    onExplain={() => handleExplain(reviewedMove)}
                    onOpenSettings={onOpenSettings}
                  />
                ) : selectedMeta ? (
                  <PendingCoachCard
                    title={selectedMoveLabel}
                    pending={session?.status === 'running'}
                    failed={session?.status === 'error'}
                  />
                ) : null}
              </>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
