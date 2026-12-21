import { Chess } from 'chess.js';

/** Static piece values in centipawns. Kings are never captured. */
export const PIECE_VALUES = Object.freeze({
  p: 100,
  n: 300,
  b: 300,
  r: 500,
  q: 900,
  k: 0,
});

/** Same values in pawns, used for material balances and display-friendly costs. */
const PAWN_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 });

const FILES = 'abcdefgh';
const KNIGHT_DELTAS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const KING_DELTAS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
const BISHOP_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const ROOK_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NO_TACTICS = Object.freeze({
  legal: false,
  isCheckmate: false,
  wasInCheck: false,
  givesCheck: false,
  promotion: null,
  capturedFreeMaterial: false,
  isSacrifice: false,
  netSacrifice: 0,
  capturedValue: 0,
  opponentGain: 0,
  sacrificedSquares: [],
});

function toCoords(square) {
  return [square.charCodeAt(0) - 97, Number.parseInt(square[1], 10)];
}

function fromCoords(file, rank) {
  if (file < 0 || file > 7 || rank < 1 || rank > 8) return null;
  return `${FILES[file]}${rank}`;
}

function otherColor(color) {
  return color === 'w' ? 'b' : 'w';
}

/** Build a square -> {type, color} map from a chess.js position. */
function boardMap(game) {
  const map = new Map();
  for (const row of game.board()) {
    for (const cell of row) {
      if (cell) map.set(cell.square, { type: cell.type, color: cell.color });
    }
  }
  return map;
}

/** Squares of `byColor` pieces that attack `target`, ignoring pins and king safety. */
function attackersOf(board, target, byColor) {
  const [file, rank] = toCoords(target);
  const out = [];

  const pawnRank = byColor === 'w' ? rank - 1 : rank + 1;
  for (const deltaFile of [-1, 1]) {
    const square = fromCoords(file + deltaFile, pawnRank);
    if (!square) continue;
    const piece = board.get(square);
    if (piece && piece.color === byColor && piece.type === 'p') out.push(square);
  }

  for (const [df, dr] of KNIGHT_DELTAS) {
    const square = fromCoords(file + df, rank + dr);
    if (!square) continue;
    const piece = board.get(square);
    if (piece && piece.color === byColor && piece.type === 'n') out.push(square);
  }

  for (const [df, dr] of KING_DELTAS) {
    const square = fromCoords(file + df, rank + dr);
    if (!square) continue;
    const piece = board.get(square);
    if (piece && piece.color === byColor && piece.type === 'k') out.push(square);
  }

  const slide = (directions, types) => {
    for (const [df, dr] of directions) {
      let f = file + df;
      let r = rank + dr;
      while (f >= 0 && f <= 7 && r >= 1 && r <= 8) {
        const square = fromCoords(f, r);
        const piece = board.get(square);
        if (piece) {
          if (piece.color === byColor && types.includes(piece.type)) out.push(square);
          break;
        }
        f += df;
        r += dr;
      }
    }
  };
  slide(BISHOP_DIRS, ['b', 'q']);
  slide(ROOK_DIRS, ['r', 'q']);
  return out;
}

/** Net gain (in centipawns) of the best capture sequence for `side` on `to`. */
function bestCaptureOnSquare(board, to, side) {
  const target = board.get(to);
  if (!target || target.color === side) return 0;
  let best = 0;
  for (const from of attackersOf(board, to, side)) {
    const gain = captureGain(board, from, to, side);
    if (gain > best) best = gain;
  }
  return best;
}

function captureGain(board, from, to, side) {
  const attacker = board.get(from);
  const target = board.get(to);
  if (!attacker || !target || attacker.color !== side || target.color === side) return 0;
  const gain = PIECE_VALUES[target.type] ?? 0;
  const next = new Map(board);
  next.delete(from);
  next.set(to, attacker);
  const recapture = bestCaptureOnSquare(next, to, otherColor(side));
  return gain - recapture;
}

function findLegalMove(game, uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci[4] : undefined;
  return (
    game
      .moves({ verbose: true })
      .find(
        (move) =>
          move.from === from &&
          move.to === to &&
          (move.promotion ?? undefined) === (promotion || undefined),
      ) ?? null
  );
}

/**
 * Static tactical facts about a legal move. Used for Brilliant/Great detection.
 *
 * A move is treated as a genuine material sacrifice when, after the move, the
 * opponent can legally capture the moved piece and the resulting static
 * exchange sequence leaves the mover down material relative to the captured
 * piece. Equal trades (e.g. bishop takes knight and is recaptured by a pawn)
 * produce zero net sacrifice and are not flagged.
 */
export function analyzeMoveTactics(fenBefore, uci) {
  if (typeof fenBefore !== 'string' || typeof uci !== 'string') return NO_TACTICS;
  let before;
  try {
    before = new Chess(fenBefore);
  } catch {
    return NO_TACTICS;
  }
  const legal = findLegalMove(before, uci);
  if (!legal) return NO_TACTICS;

  const mover = before.turn();
  const opponent = otherColor(mover);
  const wasInCheck = before.inCheck();
  const mapBefore = boardMap(before);

  let captureSquare = null;
  if (legal.captured) {
    if (legal.flags.includes('e')) {
      const [file, rank] = toCoords(legal.to);
      captureSquare = fromCoords(file, rank + (mover === 'w' ? -1 : 1));
    } else {
      captureSquare = legal.to;
    }
  }

  const capturedValue = legal.captured ? PIECE_VALUES[legal.captured] ?? 0 : 0;
  const capturedFreeMaterial = Boolean(
    captureSquare && bestCaptureOnSquare(mapBefore, captureSquare, mover) > 0,
  );

  const after = new Chess(fenBefore);
  after.move({ from: legal.from, to: legal.to, promotion: legal.promotion });
  const isCheckmate = after.isCheckmate();
  const givesCheck = after.inCheck();
  const mapAfter = boardMap(after);

  let opponentGain = 0;
  if (!isCheckmate) {
    const captures = after
      .moves({ verbose: true })
      .filter((move) => move.to === legal.to && Boolean(move.captured));
    for (const capture of captures) {
      const gain = captureGain(mapAfter, capture.from, capture.to, opponent);
      if (gain > opponentGain) opponentGain = gain;
    }
  }

  const netCentipawns = opponentGain - capturedValue;
  const isSacrifice = netCentipawns >= 100;

  return {
    legal: true,
    isCheckmate,
    wasInCheck,
    givesCheck,
    promotion: legal.promotion ?? null,
    captured: legal.captured ?? null,
    piece: legal.piece,
    capturedFreeMaterial,
    isSacrifice,
    netSacrifice: Math.max(0, netCentipawns / 100),
    capturedValue: capturedValue / 100,
    opponentGain: opponentGain / 100,
    sacrificedSquares: isSacrifice ? [legal.to] : [],
  };
}

function materialBalance(game, color) {
  let balance = 0;
  for (const row of game.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k') continue;
      const value = PAWN_VALUES[cell.type] ?? 0;
      balance += cell.color === color ? value : -value;
    }
  }
  return balance;
}

function settledBalance(fen, color, pv = []) {
  const game = new Chess(fen);
  // Start from the material balance at `fen`. Then follow the engine line and
  // record the balance after each applied ply (up to 10) so the comparison
  // reflects the settled material both sides of the PV lead to.
  let last = materialBalance(game, color);
  const limit = Math.min(pv.length, 10);
  for (let index = 0; index < limit; index += 1) {
    const move = pv[index];
    if (typeof move !== 'string' || move.length < 4) break;
    try {
      game.move({
        from: move.slice(0, 2),
        to: move.slice(2, 4),
        promotion: move.length > 4 ? move[4] : undefined,
      });
    } catch {
      break;
    }
    last = materialBalance(game, color);
    if (game.isGameOver()) break;
  }
  return last;
}

/**
 * Material (in pawns) lost by the played move compared with Stockfish's best
 * line. Follows the engine lines until material settles, and uses the material
 * balance before the opponent's previous move so a missed recapture counts.
 */
export function materialLostByMove({
  fenBefore,
  uci,
  pvAfter = [],
  bestPv = [],
  fenPrevious = null,
}) {
  if (typeof fenBefore !== 'string' || typeof uci !== 'string') return 0;
  let before;
  try {
    before = new Chess(fenBefore);
  } catch {
    return 0;
  }
  const legal = findLegalMove(before, uci);
  if (!legal) return 0;
  const mover = before.turn();

  const after = new Chess(fenBefore);
  after.move({ from: legal.from, to: legal.to, promotion: legal.promotion });

  const current = materialBalance(before, mover);
  const played = settledBalance(after.fen(), mover, pvAfter) ?? materialBalance(after, mover);
  const best = settledBalance(fenBefore, mover, bestPv) ?? current;
  let preExchange = current;
  if (fenPrevious) {
    try {
      preExchange = materialBalance(new Chess(fenPrevious), mover);
    } catch {
      preExchange = current;
    }
  }
  return Math.max(0, Math.min(best, preExchange) - played);
}
