import { Chess } from 'chess.js';

/**
 * Informational material-loss estimate for the coach card only.
 * It never decides a classification label; WintrChess classifies every move.
 *
 * Same values in pawns, used for material balances and display-friendly costs.
 */
const PAWN_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 });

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
