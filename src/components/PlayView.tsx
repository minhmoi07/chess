import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { ArrowDownUp, Cpu, Flag, LoaderCircle, Plus, RefreshCw } from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import { MoveList } from './MoveList';
import type { MoveListItem } from './MoveList';
import { NewGameModal } from './NewGameModal';
import { isAbort } from '../lib/engineClient';
import type { EngineClient } from '../lib/engineClient';
import type {
  BoardMoveInput,
  GameResult,
  Orientation,
  PlayLevel,
  PlayPreferences,
} from '../lib/types';

const START_FEN = new Chess().fen();

type Phase = 'player' | 'engine' | 'over';
type EndReason = 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fifty' | 'draw' | 'resign';

const END_REASON_LABELS: Record<EndReason, string> = {
  checkmate: 'Chiếu hết',
  stalemate: 'Hết nước đi',
  insufficient: 'Không đủ quân chiếu hết',
  repetition: 'Lặp thế cờ 3 lần',
  fifty: 'Luật 50 nước',
  draw: 'Hòa',
  resign: 'Đầu hàng',
};

interface PlayedMove extends MoveListItem {
  from: string;
  to: string;
}

function detectGameEnd(game: Chess): { result: GameResult; reason: EndReason } | null {
  if (game.isCheckmate()) {
    return { result: game.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  }
  if (game.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
  if (game.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient' };
  if (game.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'repetition' };
  if (game.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'fifty' };
  if (game.isDraw()) return { result: '1/2-1/2', reason: 'draw' };
  return null;
}

function buildPgn(game: Chess, playerColor: 'w' | 'b', level: number, result: GameResult): string {
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('.');
  const engineName = `Stockfish (Cấp ${level})`;
  game.setHeader('Event', 'Luyện tập cùng Stockfish');
  game.setHeader('Site', 'Học Cờ');
  game.setHeader('Date', date);
  game.setHeader('Round', '1');
  game.setHeader('White', playerColor === 'w' ? 'Bạn' : engineName);
  game.setHeader('Black', playerColor === 'w' ? engineName : 'Bạn');
  game.setHeader('Result', result);
  return game.pgn();
}

interface PlayViewProps {
  active: boolean;
  engine: EngineClient;
  levels: PlayLevel[];
  preferences: Pick<PlayPreferences, 'side' | 'level'>;
  onPreferencesChange: (preferences: Pick<PlayPreferences, 'side' | 'level'>) => void;
  animatePieces: boolean;
  animationMs: number;
  onGameFinished: (pgn: string, info: { playerColor: 'w' | 'b'; result: GameResult }) => void;
}

export function PlayView({
  active,
  engine,
  levels,
  preferences,
  onPreferencesChange,
  animatePieces,
  animationMs,
  onGameFinished,
}: PlayViewProps) {
  const gameRef = useRef(new Chess());
  const historyRef = useRef<PlayedMove[]>([]);
  const playerColorRef = useRef<'w' | 'b'>('w');
  const levelRef = useRef(preferences.level);
  const abortRef = useRef<AbortController | null>(null);
  const finishedRef = useRef(false);
  const initializedRef = useRef(false);
  const onGameFinishedRef = useRef(onGameFinished);
  onGameFinishedRef.current = onGameFinished;

  const [fen, setFen] = useState(START_FEN);
  const [history, setHistory] = useState<PlayedMove[]>([]);
  const [phase, setPhase] = useState<Phase>('player');
  const [playerColor, setPlayerColor] = useState<'w' | 'b'>('w');
  const [level, setLevel] = useState(preferences.level);
  const [orientation, setOrientation] = useState<Orientation>('white');
  const [result, setResult] = useState<GameResult | null>(null);
  const [endReason, setEndReason] = useState<EndReason | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [engineRetry, setEngineRetry] = useState(0);
  const [confirmResign, setConfirmResign] = useState(false);
  const [showNewGame, setShowNewGame] = useState(false);

  const finishGame = useCallback((finalResult: GameResult, reason: EndReason) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    abortRef.current?.abort();
    const pgn = buildPgn(gameRef.current, playerColorRef.current, levelRef.current, finalResult);
    setResult(finalResult);
    setEndReason(reason);
    setPhase('over');
    setEngineError(null);
    setConfirmResign(false);
    onGameFinishedRef.current(pgn, { playerColor: playerColorRef.current, result: finalResult });
  }, []);

  const startGame = useCallback(
    (next: Pick<PlayPreferences, 'side' | 'level'>) => {
      abortRef.current?.abort();
      const color: 'w' | 'b' =
        next.side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : next.side === 'white' ? 'w' : 'b';
      const game = new Chess();
      gameRef.current = game;
      historyRef.current = [];
      playerColorRef.current = color;
      levelRef.current = next.level;
      finishedRef.current = false;

      setPlayerColor(color);
      setLevel(next.level);
      setOrientation(color === 'w' ? 'white' : 'black');
      setFen(game.fen());
      setHistory([]);
      setResult(null);
      setEndReason(null);
      setEngineError(null);
      setConfirmResign(false);
      setShowNewGame(false);
      setPhase(game.turn() === color ? 'player' : 'engine');
    },
    [],
  );

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    startGame({ side: preferences.side, level: preferences.level });
    // Runs once on mount; later games start from the "Ván mới" dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handlePlayerMove = useCallback(
    (input: BoardMoveInput) => {
      if (phase !== 'player') return;
      const game = gameRef.current;
      if (game.turn() !== playerColorRef.current) return;

      const moveNumber = Number(game.fen().split(' ')[5]) || 1;
      let moved;
      try {
        moved = game.move({ from: input.from, to: input.to, promotion: input.promotion });
      } catch {
        return;
      }

      const record: PlayedMove = {
        ply: historyRef.current.length + 1,
        moveNumber,
        color: moved.color,
        san: moved.san,
        from: moved.from,
        to: moved.to,
      };
      historyRef.current = [...historyRef.current, record];
      setHistory(historyRef.current);
      setFen(game.fen());
      setEngineError(null);

      const end = detectGameEnd(game);
      if (end) {
        finishGame(end.result, end.reason);
      } else {
        setPhase('engine');
      }
    },
    [finishGame, phase],
  );

  useEffect(() => {
    if (!active || phase !== 'engine') return;
    const game = gameRef.current;
    const requestFen = game.fen();
    const controller = new AbortController();
    abortRef.current = controller;
    setEngineError(null);

    engine
      .play(requestFen, levelRef.current, controller.signal)
      .then((reply) => {
        if (controller.signal.aborted) return;
        const current = gameRef.current;
        if (current.fen() !== requestFen) return;

        const moveNumber = Number(requestFen.split(' ')[5]) || 1;
        let moved;
        try {
          moved = current.move({
            from: reply.uci.slice(0, 2),
            to: reply.uci.slice(2, 4),
            promotion: reply.uci.length > 4 ? reply.uci[4] : undefined,
          });
        } catch {
          setEngineError('Stockfish trả về nước đi không hợp lệ. Hãy thử lại.');
          return;
        }

        const record: PlayedMove = {
          ply: historyRef.current.length + 1,
          moveNumber,
          color: moved.color,
          san: moved.san,
          from: moved.from,
          to: moved.to,
        };
        historyRef.current = [...historyRef.current, record];
        setHistory(historyRef.current);
        setFen(current.fen());

        const end = detectGameEnd(current);
        if (end) finishGame(end.result, end.reason);
        else setPhase('player');
      })
      .catch((error: unknown) => {
        if (isAbort(error) || controller.signal.aborted) return;
        setEngineError(
          error instanceof Error ? error.message : 'Không lấy được nước đi từ Stockfish.',
        );
      });

    return () => {
      controller.abort();
    };
  }, [active, engine, engineRetry, fen, finishGame, phase]);

  function handleNewGame(next: Pick<PlayPreferences, 'side' | 'level'>) {
    onPreferencesChange(next);
    startGame(next);
  }

  function handleResign() {
    if (historyRef.current.length === 0 || phase === 'over') return;
    finishGame(playerColorRef.current === 'w' ? '0-1' : '1-0', 'resign');
  }

  const lastMove = history.length > 0 ? history[history.length - 1] : null;
  const levelInfo = levels.find((item) => item.level === level) ?? levels[0];
  const outcomeLabel =
    result === null
      ? ''
      : result === '1/2-1/2'
        ? 'Ván hòa'
        : (result === '1-0' ? 'w' : 'b') === playerColor
          ? 'Bạn thắng'
          : 'Máy thắng';

  return (
    <section className={active ? 'view' : 'view is-hidden'} aria-hidden={!active}>
      <div className="workspace">
        <div className="board-column">
          <div className="board-frame">
            <ChessBoard
              fen={fen}
              orientation={orientation}
              interactive={active && phase === 'player'}
              movableColor={playerColor}
              lastMove={lastMove}
              animatePieces={animatePieces}
              animationMs={animationMs}
              onMove={handlePlayerMove}
              boardLabel="Bàn cờ luyện tập"
            />
          </div>
          <div className="board-toolbar">
            <button
              type="button"
              className="tool-btn"
              title="Lật bàn cờ"
              aria-label="Lật bàn cờ"
              onClick={() => setOrientation((value) => (value === 'white' ? 'black' : 'white'))}
            >
              <ArrowDownUp size={18} strokeWidth={2.3} />
            </button>
          </div>
        </div>

        <aside className="panel play-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Chơi với máy</p>
              <h2>{phase === 'over' ? outcomeLabel : 'Ván luyện tập'}</h2>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNewGame(true)}>
              <Plus size={17} strokeWidth={2.5} />
              Ván mới
            </button>
          </div>

          {engineError ? (
            <div className="status-strip status-error" role="alert">
              <span className="status-text">{engineError}</span>
              <button type="button" className="inline-action" onClick={() => setEngineRetry((v) => v + 1)}>
                <RefreshCw size={15} strokeWidth={2.3} />
                Thử lại
              </button>
            </div>
          ) : phase === 'player' ? (
            <div className="status-strip status-player">
              <span className="turn-dot" aria-hidden="true" />
              <span className="status-text">Lượt của bạn</span>
            </div>
          ) : phase === 'engine' ? (
            <div className="status-strip status-thinking">
              <LoaderCircle size={17} className="spin" aria-hidden="true" />
              <span className="status-text">Máy đang nghĩ...</span>
            </div>
          ) : (
            <div className="status-strip status-over">
              <span className="status-text">
                {outcomeLabel}
                {endReason ? ` · ${END_REASON_LABELS[endReason]}` : ''}
              </span>
              {result && <span className="result-tag">{result}</span>}
            </div>
          )}

          <div className="game-meta">
            <span className="meta-chip">
              <Cpu size={15} strokeWidth={2.2} />
              Cấp {level}
              {levelInfo ? ` · ${levelInfo.label}` : ''}
            </span>
            <span className="meta-chip">
              <span className={`color-dot ${playerColor === 'w' ? 'is-white' : 'is-black'}`} aria-hidden="true" />
              Bạn cầm {playerColor === 'w' ? 'Trắng' : 'Đen'}
            </span>
          </div>

          <MoveList
            moves={history}
            emptyText="Nước đi sẽ hiện ở đây."
            autoScroll
          />

          <div className="panel-actions">
            {phase !== 'over' ? (
              confirmResign ? (
                <div className="resign-confirm">
                  <span>Đầu hàng và phân tích ván?</span>
                  <div className="resign-buttons">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmResign(false)}
                    >
                      Hủy
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={handleResign}>
                      Đầu hàng
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm resign-btn"
                  onClick={() => setConfirmResign(true)}
                  disabled={history.length === 0}
                  title={history.length === 0 ? 'Hãy đi ít nhất một nước trước khi đầu hàng' : undefined}
                >
                  <Flag size={16} strokeWidth={2.2} />
                  Đầu hàng
                </button>
              )
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => setShowNewGame(true)}
              >
                <Plus size={18} strokeWidth={2.5} />
                Ván mới
              </button>
            )}
          </div>
        </aside>
      </div>

      {showNewGame && (
        <NewGameModal
          defaults={{ side: preferences.side, level: preferences.level }}
          levels={levels}
          onStart={handleNewGame}
          onClose={() => setShowNewGame(false)}
        />
      )}
    </section>
  );
}
