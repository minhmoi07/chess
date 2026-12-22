/**
 * Direct integration of the WintrChess classification module.
 *
 * Source: npm package `wintrchess@1.2.12`, module `wintrchess/classify`
 * (https://github.com/WintrCat/wintrchess-lib, AGPL-3.0-only).
 * The original WintrChess `classify()` function decides every label; this
 * module only adapts our Stockfish/UCI data structures to the library's
 * `ClassifyOptions` (chessops position, contextual move and White-POV engine
 * lines) and maps its label names onto the app's Vietnamese label ids.
 */
import { normalizeMove } from 'chessops/chess';
import { parseUci } from 'chessops/util';
import { classify, CLASSIFICATIONS as WINTR_CLASSIFICATIONS } from 'wintrchess/classify';
import { contextualizeMove } from 'wintrchess/types';
import { chessFromFen, hasLegalMoveCount } from 'wintrchess/utils';
import { getWinPercentLoss } from 'wintrchess/engine';

export const WINTR_CHESS_VERSION = '1.2.12';

/**
 * WintrChess nomenclature -> app label ids.
 * `critical` is WintrChess's "only good move" (shown as Great here),
 * `okay` is its neutral playable move (shown as Good), and
 * `theory` is its opening-book classification (shown as Book).
 */
export const WINTR_LABEL_MAP = Object.freeze({
  brilliant: 'brilliant',
  critical: 'great',
  best: 'best',
  excellent: 'excellent',
  okay: 'good',
  inaccuracy: 'inaccuracy',
  mistake: 'mistake',
  blunder: 'blunder',
  miss: 'miss',
  theory: 'book',
  forced: 'forced',
});

/** Convert a side-to-move UCI score to White's point of view. */
export function scoreToWhitePov(score, sideToMove) {
  if (!score) return null;
  return {
    type: score.type,
    value: sideToMove === 'b' ? -score.value : score.value,
  };
}

/**
 * Convert Stockfish MultiPV lines from our worker into WintrChess EngineLine
 * objects: evaluation in White POV, 1-based MultiPV index and the full PV as
 * chessops ContextualMove objects.
 */
export function toWintrEngineLines(fen, lines, sideToMove) {
  const result = [];
  for (const line of lines || []) {
    if (!line || !Array.isArray(line.pvUci) || line.pvUci.length === 0) continue;
    let position = chessFromFen(fen);
    const moves = [];
    for (const uci of line.pvUci) {
      let parsed = parseUci(uci);
      if (!parsed || !('from' in parsed)) break;
      if (!position.isLegal(parsed)) {
        try {
          parsed = normalizeMove(position, parsed);
        } catch {
          break;
        }
        if (!position.isLegal(parsed)) break;
      }
      try {
        moves.push(contextualizeMove(position, parsed, false));
        position = position.clone();
        position.play(parsed);
      } catch {
        break;
      }
    }
    const evaluation = scoreToWhitePov(line.score, sideToMove);
    if (!evaluation) continue;
    // Terminal or malformed provider lines still carry a usable evaluation;
    // classify() only requires a truthy first move slot for such lines.
    const contextualMoves =
      moves.length > 0
        ? moves
        : [
            {
              from: 0,
              to: 0,
              piece: { color: sideToMove === 'w' ? 'white' : 'black', role: 'king', promoted: false },
            },
          ];
    result.push({
      depth: Number(line.depth) || 0,
      index: Number(line.multipv) || 1,
      moves: contextualMoves,
      evaluation,
    });
  }
  return result;
}

function parseMoveUci(position, uci) {
  let move = parseUci(uci);
  if (!move || !('from' in move)) {
    throw new Error(`WintrChess: nước đi UCI không hợp lệ (${uci}).`);
  }
  if (!position.isLegal(move)) {
    try {
      move = normalizeMove(position, move);
    } catch {
      // Keep the original move so isLegal below reports the real problem.
    }
  }
  if (!position.isLegal(move)) {
    throw new Error(`WintrChess: nước đi không hợp lệ trong thế cờ (${uci}).`);
  }
  return move;
}

/** Terminal engine line used only when the resulting position has no moves. */
function terminalEngineLine(depth) {
  return {
    depth: Number(depth) || 0,
    index: 1,
    evaluation: { type: 'cp', value: 0 },
    // classify() only needs a truthy first move for terminal draws; it never
    // plays it because winPercentLoss comes from the evaluation above.
    moves: [
      {
        from: 0,
        to: 0,
        piece: { color: 'white', role: 'king', promoted: false },
      },
    ],
  };
}

/**
 * Raw Win% loss of a completed move, matching WintrChess's internal
 * getWinPercentLoss() using White-POV evaluations and the mover's colour.
 */
export function rawWinPercentLoss(evalWhiteBefore, evalWhiteAfter, moverColor) {
  if (!evalWhiteBefore || !evalWhiteAfter) return null;
  return getWinPercentLoss(
    { type: evalWhiteBefore.type, value: evalWhiteBefore.value },
    { type: evalWhiteAfter.type, value: evalWhiteAfter.value },
    moverColor === 'w' ? 'white' : 'black',
  );
}

/**
 * Run WintrChess's original classify() on one played move.
 *
 * @param {object} input
 * @param {{uci:string, color:'w'|'b', beforeFen:string, afterFen:string}} input.move
 * @param {Array} input.beforeLines Stockfish lines before the move (side-to-move POV)
 * @param {Array} input.afterLines Stockfish lines after the move (side-to-move POV)
 * @param {number|null} [input.lastWinPercentLoss] Win% loss of the opponent's previous move
 * @param {string|null} [input.terminalAfter] 'checkmate' | 'draw' | null
 * @param {number} [input.depth] Fallback depth for terminal positions
 * @param {boolean} [input.forced] Optional caller-provided forced-move flag
 */
export function classifyWithWintrChess({
  move,
  beforeLines,
  afterLines,
  lastWinPercentLoss = null,
  terminalAfter = null,
  depth = 0,
  forced,
}) {
  const position = chessFromFen(move.beforeFen);
  const parsedMove = parseMoveUci(position, move.uci);
  const afterSideToMove = move.color === 'w' ? 'b' : 'w';

  // Official WintrChess website handles checkmate before point-loss logic
  // (the library's classify() assumes a searchable follow-up position).
  if (terminalAfter === 'checkmate') {
    return {
      raw: 'best',
      classification: 'best',
      label: 'best',
      isTerminalCheckmate: true,
    };
  }

  // The live WintrChess website checks Forced on the position BEFORE the move.
  // The current library checks it after the move, so we use the library's own
  // hasLegalMoveCount() on the predecessor and exclude its internal forced
  // branch to preserve the website's rule exactly.
  const forcedBeforeMove =
    typeof forced === 'boolean' ? forced : hasLegalMoveCount(position, 1);
  if (forcedBeforeMove) {
    return { raw: 'forced', classification: 'forced', label: 'forced' };
  }

  const previous = toWintrEngineLines(move.beforeFen, beforeLines, move.color);
  let current;
  if (terminalAfter === 'draw') {
    current = [terminalEngineLine(depth)];
  } else {
    current = toWintrEngineLines(move.afterFen, afterLines, afterSideToMove);
  }
  if (previous.length === 0) {
    throw new Error('WintrChess: thiếu biến Stockfish cho thế cờ trước nước đi.');
  }
  if (current.length === 0) {
    throw new Error('WintrChess: thiếu biến Stockfish cho thế cờ sau nước đi.');
  }

  const raw = classify({
    position,
    move: parsedMove,
    engineLines: { previous, current },
    lastWinPercentLoss: lastWinPercentLoss ?? undefined,
    exclude: new Set(['forced']),
  });

  if (!Object.prototype.hasOwnProperty.call(WINTR_LABEL_MAP, raw)) {
    throw new Error(`WintrChess: nhãn không được hỗ trợ (${raw}).`);
  }
  const mapped = WINTR_LABEL_MAP[raw];
  return { raw, classification: mapped, label: mapped };
}

export function isKnownWintrClassification(label) {
  return WINTR_CLASSIFICATIONS.includes(label);
}
