import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { Chess } from 'chess.js';
import type { Move, Square } from 'chess.js';
import { formatEval, whiteWinPercent } from '../lib/format';
import type { BoardMoveInput, EngineScore, Orientation } from '../lib/types';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = [8, 7, 6, 5, 4, 3, 2, 1] as const;
const PROMOTION_PIECES = ['q', 'r', 'b', 'n'] as const;

const PIECE_NAMES: Record<string, string> = {
  p: 'tốt',
  n: 'mã',
  b: 'tượng',
  r: 'xe',
  q: 'hậu',
  k: 'vua',
};

function pieceCode(color: string, type: string): string {
  return `${color}${type.toUpperCase()}`;
}

export interface BoardArrow {
  from: string;
  to: string;
}

interface ChessBoardProps {
  fen: string;
  orientation: Orientation;
  interactive?: boolean;
  /** Which color may be picked up. Defaults to the side to move. */
  movableColor?: 'w' | 'b' | null;
  lastMove?: { from: string; to: string } | null;
  /** Stockfish's suggested move, drawn as a green arrow over the board. */
  arrow?: BoardArrow | null;
  onMove?: (move: BoardMoveInput, san: string) => void;
  boardLabel?: string;
}

/** Center of a square in an 800x800 viewBox (each square is 100 units). */
function squareCenter(square: string, orientation: Orientation): { x: number; y: number } | null {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const file = square.charCodeAt(0) - 97;
  const rank = square.charCodeAt(1) - 48;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 8 - rank : rank - 1;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

interface ArrowGeometry {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  head: string;
}

function buildArrowGeometry(arrow: BoardArrow, orientation: Orientation): ArrowGeometry | null {
  const start = squareCenter(arrow.from, orientation);
  const end = squareCenter(arrow.to, orientation);
  if (!start || !end || (start.x === end.x && start.y === end.y)) return null;

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const tipX = end.x - ux * 26;
  const tipY = end.y - uy * 26;
  const baseX = tipX - ux * 54;
  const baseY = tipY - uy * 54;
  const perpX = -uy * 31;
  const perpY = ux * 31;

  return {
    x1: start.x,
    y1: start.y,
    x2: baseX + ux * 6,
    y2: baseY + uy * 6,
    head: `${tipX},${tipY} ${baseX + perpX},${baseY + perpY} ${baseX - perpX},${baseY - perpY}`,
  };
}

interface PromotionState {
  from: Square;
  to: Square;
  color: 'w' | 'b';
}

export function ChessBoard({
  fen,
  orientation,
  interactive = false,
  movableColor = null,
  lastMove = null,
  arrow = null,
  onMove,
  boardLabel = 'Bàn cờ',
}: ChessBoardProps) {
  const game = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<PromotionState | null>(null);
  const [dragFrom, setDragFrom] = useState<Square | null>(null);
  const justDraggedRef = useRef(false);

  useEffect(() => {
    setSelected(null);
    setPromotion(null);
    setDragFrom(null);
  }, [fen]);

  const displayedFiles = orientation === 'white' ? [...FILES] : [...FILES].reverse();
  const displayedRanks = orientation === 'white' ? [...RANKS] : [...RANKS].reverse();

  const pieces = useMemo(() => {
    const map = new Map<string, { type: string; color: 'w' | 'b' }>();
    for (const row of game.board()) {
      for (const cell of row) {
        if (cell) map.set(cell.square, { type: cell.type, color: cell.color });
      }
    }
    return map;
  }, [game]);

  const turn = game.turn();
  const canControl = interactive && !promotion && (movableColor === null || movableColor === turn);

  const movesFromSelected = useMemo<Move[]>(() => {
    if (!selected) return [];
    try {
      return game.moves({ square: selected, verbose: true });
    } catch {
      return [];
    }
  }, [game, selected]);

  const targets = useMemo(() => {
    const map = new Map<string, Move[]>();
    for (const move of movesFromSelected) {
      const list = map.get(move.to) ?? [];
      list.push(move);
      map.set(move.to, list);
    }
    return map;
  }, [movesFromSelected]);

  const checkSquare = useMemo(() => {
    if (!game.inCheck()) return null;
    for (const [square, piece] of pieces) {
      if (piece.type === 'k' && piece.color === turn) return square;
    }
    return null;
  }, [game, pieces, turn]);

  function selectSquare(square: Square) {
    setSelected(square);
    setDragFrom(null);
  }

  function commitMove(from: Square, to: Square, chosenPromotion?: BoardMoveInput['promotion']) {
    const options = game.moves({ square: from, verbose: true }).filter((move) => move.to === to);
    if (options.length === 0) return;

    setSelected(null);
    if (options.some((move) => move.promotion) && !chosenPromotion) {
      const color = options[0].color;
      setPromotion({ from, to, color });
      return;
    }

    const match =
      options.find((move) => (move.promotion ?? undefined) === chosenPromotion) ?? options[0];
    onMove?.(
      { from, to, promotion: match.promotion as BoardMoveInput['promotion'] },
      match.san,
    );
  }

  function handleSquareClick(square: Square) {
    if (!canControl || justDraggedRef.current) return;

    if (selected) {
      if (square === selected) {
        setSelected(null);
        return;
      }
      if (targets.has(square)) {
        commitMove(selected, square);
        return;
      }
      const piece = pieces.get(square);
      if (piece && piece.color === turn) selectSquare(square);
      else setSelected(null);
      return;
    }

    const piece = pieces.get(square);
    if (piece && piece.color === turn) selectSquare(square);
  }

  function handleDragStart(event: DragEvent<HTMLImageElement>, square: Square) {
    if (!canControl) {
      event.preventDefault();
      return;
    }
    if (selected !== square) setSelected(square);
    setDragFrom(square);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', square);
  }

  function handleDragOver(event: DragEvent<HTMLButtonElement>, square: string) {
    if (!canControl || !selected || !targets.has(square)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>, square: Square) {
    if (!canControl || !selected) return;
    const from = (event.dataTransfer.getData('text/plain') || dragFrom || selected) as Square;
    if (!targets.has(square) || from === square) return;
    event.preventDefault();
    event.stopPropagation();
    setDragFrom(null);
    commitMove(from, square);
  }

  function handleDragEnd() {
    setDragFrom(null);
    justDraggedRef.current = true;
    window.setTimeout(() => {
      justDraggedRef.current = false;
    }, 60);
  }

  function handlePromotionPick(piece: (typeof PROMOTION_PIECES)[number]) {
    if (!promotion) return;
    const { from, to } = promotion;
    setPromotion(null);
    commitMove(from, to, piece);
  }

  const promotionCol = promotion ? displayedFiles.indexOf(promotion.to[0] as (typeof FILES)[number]) : 0;
  const promotionRow = promotion ? displayedRanks.indexOf(Number(promotion.to[1]) as (typeof RANKS)[number]) : 0;
  const arrowGeometry = arrow ? buildArrowGeometry(arrow, orientation) : null;

  return (
    <div
      className={`chessboard ${interactive ? 'is-interactive' : ''}`}
      role="grid"
      aria-label={boardLabel}
      data-orientation={orientation}
    >
      {displayedRanks.map((rank, rowIndex) =>
        displayedFiles.map((file, colIndex) => {
          const square = `${file}${rank}` as Square;
          const piece = pieces.get(square);
          const fileIndex = FILES.indexOf(file);
          const isLight = (fileIndex + rank) % 2 === 0;
          const isLast = Boolean(lastMove && (lastMove.from === square || lastMove.to === square));
          const isSelected = selected === square;
          const squareTargets = targets.get(square);
          const isTarget = Boolean(squareTargets && squareTargets.length > 0);
          const isCapture = Boolean(
            squareTargets?.some((move) => move.flags.includes('c') || move.flags.includes('e')),
          );
          const isCheck = checkSquare === square;
          const canDragPiece = canControl && Boolean(piece) && piece?.color === turn;

          const label = `${square}${piece ? `, ${PIECE_NAMES[piece.type]} ${piece.color === 'w' ? 'trắng' : 'đen'}` : ''}`;

          return (
            <button
              key={square}
              type="button"
              className={[
                'square',
                isLight ? 'sq-light' : 'sq-dark',
                isLast ? 'is-last' : '',
                isSelected ? 'is-selected' : '',
                isTarget ? 'is-target' : '',
                isCapture ? 'is-capture' : '',
                isCheck ? 'is-check' : '',
                dragFrom === square ? 'is-dragging' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              data-square={square}
              aria-label={label}
              disabled={!interactive}
              onClick={() => handleSquareClick(square)}
              onDragOver={(event) => handleDragOver(event, square)}
              onDrop={(event) => handleDrop(event, square)}
            >
              {colIndex === 0 && <span className="coord coord-rank">{rank}</span>}
              {rowIndex === 7 && <span className="coord coord-file">{file}</span>}
              {isTarget && <span className={`move-hint ${isCapture ? 'is-capture' : ''}`} aria-hidden="true" />}
              {piece && (
                <img
                  className="piece"
                  src={`/pieces/staunty/${pieceCode(piece.color, piece.type)}.svg`}
                  alt=""
                  draggable={canDragPiece}
                  onDragStart={(event) => handleDragStart(event, square)}
                  onDragEnd={handleDragEnd}
                />
              )}
            </button>
          );
        }),
      )}

      {arrowGeometry && (
        <svg className="board-arrow" viewBox="0 0 800 800" aria-hidden="true" focusable="false">
          <line
            className="board-arrow-line"
            x1={arrowGeometry.x1}
            y1={arrowGeometry.y1}
            x2={arrowGeometry.x2}
            y2={arrowGeometry.y2}
          />
          <polygon className="board-arrow-head" points={arrowGeometry.head} />
        </svg>
      )}

      {promotion && (
        <div
          className="promotion-layer"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPromotion(null);
          }}
        >
          <div
            className="promotion-menu"
            role="menu"
            aria-label="Chọn quân phong cấp"
            style={{
              left: `${promotionCol * 12.5}%`,
              width: '12.5%',
              ...(promotionRow <= 3 ? { top: 0 } : { bottom: 0 }),
            }}
          >
            {PROMOTION_PIECES.map((piece) => (
              <button
                key={piece}
                type="button"
                role="menuitem"
                aria-label={`Phong cấp ${PIECE_NAMES[piece]}`}
                onClick={() => handlePromotionPick(piece)}
              >
                <img src={`/pieces/staunty/${pieceCode(promotion.color, piece)}.svg`} alt="" draggable={false} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function EvalBar({
  score,
  orientation,
}: {
  score: EngineScore | null | undefined;
  orientation: Orientation;
}) {
  const percent = Math.max(0, Math.min(100, whiteWinPercent(score)));
  return (
    <div
      className="eval-bar"
      title={`Đánh giá Stockfish: ${formatEval(score)} (góc nhìn Trắng)`}
      aria-label={`Đánh giá Stockfish ${formatEval(score)}`}
      role="img"
    >
      <div className={`eval-bar-white orient-${orientation}`} style={{ height: `${percent}%` }} />
      <span className="eval-bar-tick" aria-hidden="true" />
    </div>
  );
}
