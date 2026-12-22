import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent } from 'react';
import { Chess } from 'chess.js';
import type { Move, Square } from 'chess.js';
import { ClassIcon } from './ClassBadge';
import {
  CLASSIFICATION_DESCRIPTIONS,
  CLASSIFICATION_LABELS,
  formatEval,
  whiteWinPercent,
} from '../lib/format';
import type { BoardMoveInput, Classification, EngineScore, Orientation } from '../lib/types';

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

function pieceSrc(color: string, type: string): string {
  return `/pieces/staunty/${pieceCode(color, type)}.svg`;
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
  /** User preference: hide the suggested-move arrow while keeping analysis data. */
  showArrow?: boolean;
  /** Slide moved pieces between positions (respects reduced-motion). */
  animatePieces?: boolean;
  /** Slide duration in milliseconds (clamped to 180–220ms). */
  animationMs?: number;
  /** Classification of the move that led to this position; shown on the board corner. */
  mark?: Classification | null;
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

function displayCoords(
  square: string,
  orientation: Orientation,
): { col: number; row: number } | null {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const file = square.charCodeAt(0) - 97;
  const rank = square.charCodeAt(1) - 48;
  return {
    col: orientation === 'white' ? file : 7 - file,
    row: orientation === 'white' ? 8 - rank : rank - 1,
  };
}

interface ArrowGeometry {
  path: string;
  head: string;
}

/**
 * Smooth curved arrow with a balanced arrowhead. The path is a quadratic
 * Bézier curve ending at the arrowhead base, aligned with the curve tangent.
 */
function buildArrowGeometry(arrow: BoardArrow, orientation: Orientation): ArrowGeometry | null {
  const start = squareCenter(arrow.from, orientation);
  const end = squareCenter(arrow.to, orientation);
  if (!start || !end || (start.x === end.x && start.y === end.y)) return null;

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const perpX = -uy;
  const perpY = ux;

  // Leave a little room around the origin piece and stop just short of the
  // destination centre so the arrowhead stays clear of the piece.
  const tailX = start.x + ux * 12;
  const tailY = start.y + uy * 12;
  const tipX = end.x - ux * 12;
  const tipY = end.y - uy * 12;

  // Gentle bow to the side; clamped so long arrows stay on the board.
  const bow = Math.min(42, Math.max(12, length * 0.11));
  const midX = (tailX + tipX) / 2;
  const midY = (tailY + tipY) / 2;
  const controlX = Math.max(20, Math.min(780, midX + perpX * bow));
  const controlY = Math.max(20, Math.min(780, midY + perpY * bow));

  // Tangent at the end of the quadratic curve points from control to tip.
  const tanX = tipX - controlX;
  const tanY = tipY - controlY;
  const tanLength = Math.hypot(tanX, tanY) || 1;
  const tx = tanX / tanLength;
  const ty = tanY / tanLength;
  const headLength = Math.min(62, Math.max(42, length * 0.24));
  const headHalfWidth = headLength * 0.48;
  const baseX = tipX - tx * headLength;
  const baseY = tipY - ty * headLength;
  const sideX = -ty * headHalfWidth;
  const sideY = tx * headHalfWidth;

  return {
    path: `M ${tailX.toFixed(1)} ${tailY.toFixed(1)} Q ${controlX.toFixed(1)} ${controlY.toFixed(1)} ${baseX.toFixed(1)} ${baseY.toFixed(1)}`,
    head: [
      `${tipX.toFixed(1)},${tipY.toFixed(1)}`,
      `${(baseX + sideX).toFixed(1)},${(baseY + sideY).toFixed(1)}`,
      `${(baseX - sideX).toFixed(1)},${(baseY - sideY).toFixed(1)}`,
    ].join(' '),
  };
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface PromotionState {
  from: Square;
  to: Square;
  color: 'w' | 'b';
}

type BoardPieces = Map<string, { type: string; color: 'w' | 'b' }>;

interface SlideItem {
  piece: { type: string; color: 'w' | 'b' };
  fromX: number;
  fromY: number;
  dx: number;
  dy: number;
  toSquare: string;
}

interface SlideState {
  id: number;
  duration: number;
  items: SlideItem[];
  hideSquares: string[];
}

function compatiblePieceTypes(fromType: string, toType: string): boolean {
  if (fromType === toType) return true;
  const promoted = new Set(['q', 'r', 'b', 'n']);
  // Forward promotion (pawn -> piece) or backward navigation (piece -> pawn).
  return (fromType === 'p' && promoted.has(toType)) || (toType === 'p' && promoted.has(fromType));
}

function slideItem(
  piece: { type: string; color: 'w' | 'b' },
  fromSquare: string,
  toSquare: string,
  orientation: Orientation,
): SlideItem | null {
  const fromCoords = displayCoords(fromSquare, orientation);
  const toCoords = displayCoords(toSquare, orientation);
  if (!fromCoords || !toCoords) return null;
  return {
    piece,
    fromX: fromCoords.col,
    fromY: fromCoords.row,
    dx: toCoords.col - fromCoords.col,
    dy: toCoords.row - fromCoords.row,
    toSquare,
  };
}

/**
 * Derive the sliding piece(s) purely from the board difference. Because the
 * same routine is used for forward and backward history navigation, any piece
 * that disappeared from square A and reappeared as the same (or promoted)
 * piece on square B slides from A to B — regardless of which move the target
 * position highlights as its `lastMove`.
 *
 * Handles normal moves, captures (including restored captures when stepping
 * backwards), castling (king + rook), en passant and promotions. Captured
 * pieces appear/disappear instantly; on backward captures the restored piece
 * is hidden under the gliding piece until the slide finishes.
 */
function buildSlideState(
  prevBoard: BoardPieces,
  nextBoard: BoardPieces,
  orientation: Orientation,
): { items: SlideItem[]; hideSquares: string[] } {
  const squares = new Set<string>([...prevBoard.keys(), ...nextBoard.keys()]);
  const removed: Array<{ square: string; piece: { type: string; color: 'w' | 'b' } }> = [];
  const added: Array<{ square: string; piece: { type: string; color: 'w' | 'b' } }> = [];

  for (const square of squares) {
    const before = prevBoard.get(square);
    const after = nextBoard.get(square);
    if (before && after && before.type === after.type && before.color === after.color) continue;
    if (before) removed.push({ square, piece: before });
    if (after) added.push({ square, piece: after });
  }

  // A real legal half-move changes at most two own pieces (castling) and
  // removes at most two pieces (moving piece + captured piece). Anything
  // larger is an arbitrary FEN jump (new game, imported position, ...).
  if (added.length === 0 || added.length > 2 || removed.length === 0 || removed.length > 2) {
    return { items: [], hideSquares: [] };
  }

  const usedRemoved = new Set<number>();
  const pairedAdded = new Set<number>();
  const items: SlideItem[] = [];
  const hidden = new Set<string>();

  added.forEach((target, targetIndex) => {
    let bestIndex = -1;
    let bestScore = -Infinity;
    removed.forEach((source, sourceIndex) => {
      if (usedRemoved.has(sourceIndex) || source.square === target.square) return;
      if (source.piece.color !== target.piece.color) return;
      if (!compatiblePieceTypes(source.piece.type, target.piece.type)) return;
      let score = source.piece.type === target.piece.type ? 10 : 2;
      const fromCoords = displayCoords(source.square, orientation);
      const toCoords = displayCoords(target.square, orientation);
      if (fromCoords && toCoords) {
        const distance =
          Math.abs(fromCoords.col - toCoords.col) + Math.abs(fromCoords.row - toCoords.row);
        score -= distance * 0.05;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIndex = sourceIndex;
      }
    });
    if (bestIndex < 0) return;
    usedRemoved.add(bestIndex);
    pairedAdded.add(targetIndex);
    const source = removed[bestIndex];
    const item = slideItem(target.piece, source.square, target.square, orientation);
    if (!item) return;
    items.push(item);
    hidden.add(target.square);
    // Backward capture: the captured piece is restored on the square the
    // moving piece just left. Hide it until the slide overlay is removed.
    const restored = nextBoard.get(source.square);
    if (restored) hidden.add(source.square);
  });

  if (items.length === 0 || pairedAdded.size !== items.length) {
    return { items: [], hideSquares: [] };
  }

  // Any remaining newly appeared piece must be a captured piece restored by
  // stepping backwards: either on the square the mover just left (normal
  // capture) or on the adjacent square of an en passant capture. The restored
  // piece is always the opposite color and next to the sliding path.
  for (let index = 0; index < added.length; index += 1) {
    if (pairedAdded.has(index)) continue;
    const target = added[index];
    const targetCoords = displayCoords(target.square, orientation);
    const restoredByBackwardCapture =
      Boolean(targetCoords) &&
      Boolean(usedRemoved.size) &&
      items.every((item) => item.piece.color !== target.piece.color) &&
      items.some((item) => {
        const sourceCoords = { col: item.fromX, row: item.fromY };
        const destCoords = { col: item.fromX + item.dx, row: item.fromY + item.dy };
        const adjacent = (point: { col: number; row: number }) =>
          Math.max(Math.abs(point.col - targetCoords!.col), Math.abs(point.row - targetCoords!.row)) <= 1;
        return adjacent(sourceCoords) || adjacent(destCoords);
      });
    if (!restoredByBackwardCapture) {
      return { items: [], hideSquares: [] };
    }
    hidden.add(target.square);
  }

  return { items, hideSquares: [...hidden] };
}

export function ChessBoard({
  fen,
  orientation,
  interactive = false,
  movableColor = null,
  lastMove = null,
  arrow = null,
  showArrow = true,
  animatePieces = true,
  animationMs = 200,
  mark = null,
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
    const map: BoardPieces = new Map();
    for (const row of game.board()) {
      for (const cell of row) {
        if (cell) map.set(cell.square, { type: cell.type, color: cell.color });
      }
    }
    return map;
  }, [game]);

  // ----- Piece slide animation -----
  const [slide, setSlide] = useState<SlideState | null>(null);
  const [hiddenSquares, setHiddenSquares] = useState<Set<string>>(() => new Set());
  const prevBoardRef = useRef<{ fen: string; orientation: Orientation; board: BoardPieces } | null>(
    null,
  );
  const slideTimerRef = useRef<number | null>(null);
  const slideIdRef = useRef(0);

  useLayoutEffect(() => {
    const prev = prevBoardRef.current;
    if (!prev) {
      prevBoardRef.current = { fen, orientation, board: pieces };
      return;
    }
    if (prev.fen === fen) {
      if (prev.orientation !== orientation) {
        if (slideTimerRef.current !== null) {
          window.clearTimeout(slideTimerRef.current);
          slideTimerRef.current = null;
          slideIdRef.current += 1;
          setSlide(null);
          setHiddenSquares(new Set());
        }
        prevBoardRef.current = { fen, orientation, board: pieces };
      }
      return;
    }

    const previousBoard = prev.board;
    const previousOrientation = prev.orientation;
    prevBoardRef.current = { fen, orientation, board: pieces };

    const duration = Math.max(180, Math.min(220, Math.round(Number(animationMs) || 200)));
    if (!animatePieces || previousOrientation !== orientation || prefersReducedMotion()) {
      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
        slideTimerRef.current = null;
        slideIdRef.current += 1;
        setSlide(null);
        setHiddenSquares(new Set());
      }
      return;
    }

    const { items, hideSquares } = buildSlideState(previousBoard, pieces, orientation);
    if (items.length === 0) {
      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
        slideTimerRef.current = null;
        slideIdRef.current += 1;
        setSlide(null);
        setHiddenSquares(new Set());
      }
      return;
    }

    if (slideTimerRef.current !== null) window.clearTimeout(slideTimerRef.current);
    const id = ++slideIdRef.current;
    setSlide({ id, duration, items, hideSquares });
    setHiddenSquares(new Set(hideSquares));
    slideTimerRef.current = window.setTimeout(() => {
      slideTimerRef.current = null;
      setSlide((current) => (current && current.id === id ? null : current));
      setHiddenSquares((current) => (current.size === 0 ? current : new Set()));
    }, duration + 45);
  }, [fen, orientation, animatePieces, animationMs, pieces]);

  useEffect(() => {
    return () => {
      if (slideTimerRef.current !== null) window.clearTimeout(slideTimerRef.current);
    };
  }, []);

  // ----- Animated arrow -----
  const [shownArrow, setShownArrow] = useState<{
    arrow: BoardArrow;
    phase: 'in' | 'out';
    seq: number;
    orientation: Orientation;
  } | null>(null);
  const arrowSeqRef = useRef(0);
  const arrowActive = showArrow && arrow ? arrow : null;
  const arrowFrom = arrowActive?.from;
  const arrowTo = arrowActive?.to;

  useLayoutEffect(() => {
    if (arrowFrom && arrowTo) {
      setShownArrow((prev) => {
        if (
          prev &&
          prev.phase === 'in' &&
          prev.orientation === orientation &&
          prev.arrow.from === arrowFrom &&
          prev.arrow.to === arrowTo
        ) {
          return prev;
        }
        arrowSeqRef.current += 1;
        return {
          arrow: { from: arrowFrom, to: arrowTo },
          phase: 'in',
          seq: arrowSeqRef.current,
          orientation,
        };
      });
      return;
    }
    setShownArrow((prev) => (prev && prev.phase === 'in' ? { ...prev, phase: 'out' } : prev));
    const timer = window.setTimeout(() => {
      setShownArrow((prev) => (prev && prev.phase === 'out' ? null : prev));
    }, 170);
    return () => window.clearTimeout(timer);
  }, [arrowFrom, arrowTo, orientation]);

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

  const promotionCol = promotion
    ? displayedFiles.indexOf(promotion.to[0] as (typeof FILES)[number])
    : 0;
  const promotionRow = promotion
    ? displayedRanks.indexOf(Number(promotion.to[1]) as (typeof RANKS)[number])
    : 0;
  const arrowGeometry = shownArrow
    ? buildArrowGeometry(shownArrow.arrow, shownArrow.orientation)
    : null;
  const markCoords = mark && lastMove ? displayCoords(lastMove.to, orientation) : null;
  // Badge sits on the least-obstructive corner of the destination square and
  // flips inward on board edges so it never clips or covers the piece centre.
  const markAnchor = markCoords
    ? {
        x: markCoords.col === 7 ? markCoords.col * 12.5 : (markCoords.col + 1) * 12.5,
        y: markCoords.row === 0 ? (markCoords.row + 1) * 12.5 : markCoords.row * 12.5,
      }
    : null;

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
                hiddenSquares.has(square) ? 'is-slide-target' : '',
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
              {isTarget && (
                <span className={`move-hint ${isCapture ? 'is-capture' : ''}`} aria-hidden="true" />
              )}
              {piece && (
                <img
                  className="piece"
                  src={pieceSrc(piece.color, piece.type)}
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

      {slide && slide.items.length > 0 && (
        <div className="piece-slide-layer" aria-hidden="true">
          {slide.items.map((item, index) => (
            <div
              key={`${slide.id}-${index}`}
              className="piece-slide"
              style={
                {
                  left: `${item.fromX * 12.5}%`,
                  top: `${item.fromY * 12.5}%`,
                  animationDuration: `${slide.duration}ms`,
                  '--slide-dx': `${item.dx * 100}%`,
                  '--slide-dy': `${item.dy * 100}%`,
                } as CSSProperties
              }
            >
              <img
                className="piece"
                src={pieceSrc(item.piece.color, item.piece.type)}
                alt=""
                draggable={false}
              />
            </div>
          ))}
        </div>
      )}

      {shownArrow && arrowGeometry && (
        <svg className="board-arrow" viewBox="0 0 800 800" aria-hidden="true" focusable="false">
          <g
            key={`${shownArrow.seq}-${shownArrow.orientation}`}
            className={`board-arrow-shape ${shownArrow.phase === 'out' ? 'is-leaving' : 'is-entering'}`}
          >
            <path className="board-arrow-line" d={arrowGeometry.path} />
            <polygon className="board-arrow-head" points={arrowGeometry.head} />
          </g>
        </svg>
      )}

      {mark && markAnchor && (
        <div
          className={`board-mark mark-${mark}`}
          style={{
            left: `${markAnchor.x}%`,
            top: `${markAnchor.y}%`,
          }}
          title={`${CLASSIFICATION_LABELS[mark]} — ${CLASSIFICATION_DESCRIPTIONS[mark]}`}
          aria-label={CLASSIFICATION_LABELS[mark]}
          role="img"
        >
          <ClassIcon classification={mark} size={13} strokeWidth={2.9} />
        </div>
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
                <img src={pieceSrc(promotion.color, piece)} alt="" draggable={false} />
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
    <div className="eval-bar-wrap">
      <div
        className="eval-bar"
        title={`Đánh giá Stockfish: ${formatEval(score)} (góc nhìn Trắng)`}
        aria-label={`Đánh giá Stockfish ${formatEval(score)}`}
        role="img"
      >
        <div className={`eval-bar-white orient-${orientation}`} style={{ height: `${percent}%` }} />
        <span className="eval-bar-tick" aria-hidden="true" />
      </div>
      <span className="eval-bar-value" aria-hidden="true">
        {formatEval(score)}
      </span>
    </div>
  );
}
