import { Chess } from 'chess.js';
import { EngineError, abortError } from '../engine/pool.js';
import { classifyMove, emptyCounts, negateScore, summarizeAccuracy } from './classify.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PV_LIMIT = 8;
const HEADER_KEYS = [
  'Event',
  'Site',
  'Date',
  'Round',
  'White',
  'Black',
  'Result',
  'WhiteElo',
  'BlackElo',
  'ECO',
  'Opening',
  'TimeControl',
  'Termination',
  'FEN',
];
const VALID_RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

export class ReviewInputError extends Error {
  constructor(message, code = 'INVALID_PGN') {
    super(message);
    this.name = 'ReviewInputError';
    this.code = code;
  }
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

function cleanHeaders(raw = {}) {
  const headers = {};
  for (const key of HEADER_KEYS) {
    const value = raw[key];
    if (typeof value === 'string' && value.length > 0) {
      headers[key] = value.slice(0, 160);
    }
  }
  return headers;
}

/**
 * Parse a PGN string into replayable moves. Throws ReviewInputError with a
 * Vietnamese, user-facing message when the input cannot be analyzed.
 */
export function parsePgn(pgnInput, { maxPgnChars = 120_000, maxPlies = 200 } = {}) {
  if (typeof pgnInput !== 'string') {
    throw new ReviewInputError('PGN không hợp lệ.', 'INVALID_PGN');
  }
  const pgn = pgnInput.trim();
  if (!pgn) throw new ReviewInputError('Hãy dán PGN hoặc chọn tệp .pgn.', 'EMPTY_PGN');
  if (pgn.length > maxPgnChars) {
    throw new ReviewInputError('PGN quá dài. Hãy dùng ván ngắn hơn.', 'PGN_TOO_LONG');
  }

  const parsed = new Chess();
  try {
    parsed.loadPgn(pgn);
  } catch (error) {
    throw new ReviewInputError(`PGN không hợp lệ: ${String(error.message).slice(0, 160)}`, 'INVALID_PGN');
  }

  const headers = cleanHeaders(parsed.getHeaders());
  const history = parsed.history({ verbose: true });
  if (history.length === 0) {
    throw new ReviewInputError('PGN không có nước đi nào để phân tích.', 'EMPTY_PGN');
  }
  if (history.length > maxPlies) {
    throw new ReviewInputError(
      `PGN có ${history.length} nước rưỡi, vượt giới hạn ${maxPlies} nước rưỡi mỗi ván.`,
      'PGN_TOO_LONG',
    );
  }

  const startFen = headers.FEN || START_FEN;
  let replay;
  try {
    replay = new Chess(startFen);
  } catch {
    throw new ReviewInputError('FEN trong PGN không hợp lệ.', 'INVALID_PGN');
  }

  const moves = [];
  for (let index = 0; index < history.length; index += 1) {
    const entry = history[index];
    const beforeFen = replay.fen();
    let moved;
    try {
      moved = replay.move(entry.san);
    } catch {
      throw new ReviewInputError(`Không thể phát lại nước ${entry.san} trong PGN.`, 'INVALID_PGN');
    }
    const afterFen = replay.fen();

    let terminalAfter = null;
    let winnerAfter = null;
    if (replay.isCheckmate()) {
      terminalAfter = 'checkmate';
      winnerAfter = moved.color;
    } else if (replay.isGameOver()) {
      terminalAfter = 'draw';
    }

    moves.push({
      ply: index + 1,
      moveNumber: Number.parseInt(beforeFen.split(' ')[5], 10) || 1,
      color: moved.color,
      san: moved.san,
      uci: `${moved.from}${moved.to}${moved.promotion || ''}`,
      from: moved.from,
      to: moved.to,
      captured: moved.captured || null,
      promotion: moved.promotion || null,
      beforeFen,
      afterFen,
      terminalAfter,
      winnerAfter,
    });
  }

  const headerResult = VALID_RESULTS.has(headers.Result) ? headers.Result : null;
  let result = '*';
  if (replay.isCheckmate()) {
    result = replay.turn() === 'w' ? '0-1' : '1-0';
  } else if (headerResult && headerResult !== '*') {
    result = headerResult;
  } else if (replay.isDraw()) {
    result = '1/2-1/2';
  }

  return {
    headers: { ...headers, Result: result },
    result,
    startFen,
    finalFen: replay.fen(),
    moves,
  };
}

/**
 * Convert a list of UCI moves into SAN from a starting FEN. Stops quietly at
 * the first move that cannot be replayed.
 */
export function pvToSan(fen, pvUci, maxPlies = PV_LIMIT) {
  const game = new Chess(fen);
  const san = [];
  for (const uci of pvUci.slice(0, maxPlies)) {
    if (typeof uci !== 'string' || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const moved = game.move({ from, to, promotion });
      san.push(moved.san);
    } catch {
      break;
    }
    if (game.isGameOver()) break;
  }
  return san;
}

export function uciToSan(fen, uci) {
  return pvToSan(fen, [uci], 1)[0] || null;
}

function publicEngineLine(line) {
  return {
    multipv: line.multipv,
    depth: line.depth,
    score: { type: line.score.type, value: line.score.value },
    pvUci: line.pvUci.slice(0, PV_LIMIT),
    pvSan: line.pvSan.slice(0, PV_LIMIT),
  };
}

async function analyzePosition(position, { pool, depth, movetimeMs, signal }) {
  if (position.terminal) {
    return { fen: position.fen, terminal: position.terminal, winner: position.winner, lines: [] };
  }
  const result = await pool.submit({
    fen: position.fen,
    depth,
    movetimeMs,
    skill: 20,
    multipv: 3,
    priority: 1,
    signal,
  });
  throwIfAborted(signal);

  const lines = result.lines
    .map((line) => ({
      multipv: line.multipv,
      depth: line.depth,
      score: { type: line.score.type, value: line.score.value },
      pvUci: line.pvUci.slice(0, PV_LIMIT),
      pvSan: pvToSan(position.fen, line.pvUci, PV_LIMIT),
    }))
    .filter((line) => line.pvSan.length > 0);

  if (lines.length === 0) {
    throw new EngineError('Stockfish không trả về biến hợp lệ cho thế cờ này.', 'ENGINE_EMPTY');
  }
  return { fen: position.fen, terminal: null, winner: null, lines };
}

/**
 * Combine Stockfish's analysis of the position before and after a move.
 * Every evaluation here is either raw Stockfish or a sign flip of it.
 */
export function buildMoveReview(move, before, after) {
  const bestLine = before.lines[0];
  if (!bestLine) throw new EngineError('Thiếu dữ liệu Stockfish cho thế cờ trước nước đi.', 'ENGINE_EMPTY');

  const bestUci = bestLine.pvUci[0] || null;
  const bestSan = bestLine.pvSan[0] || (bestUci ? uciToSan(move.beforeFen, bestUci) : null) || bestUci;
  const isBest = Boolean(bestUci) && move.uci.toLowerCase() === bestUci.toLowerCase();

  // Before the move the side to move is the mover, so Stockfish's score is
  // already from the mover's perspective.
  const evalBefore = { type: bestLine.score.type, value: bestLine.score.value };

  // After the move it is the opponent's turn. Flip the score so both
  // evaluations describe the same player's chances.
  let evalAfter;
  if (after.terminal === 'checkmate') {
    evalAfter = { type: 'mate', value: 1 };
  } else if (after.terminal === 'draw') {
    evalAfter = { type: 'cp', value: 0 };
  } else {
    const topAfter = after.lines[0];
    if (!topAfter) throw new EngineError('Thiếu dữ liệu Stockfish cho thế cờ sau nước đi.', 'ENGINE_EMPTY');
    evalAfter = negateScore(topAfter.score);
  }

  const evalWhiteBefore = move.color === 'w' ? evalBefore : negateScore(evalBefore);
  const evalWhiteAfter = move.color === 'w' ? evalAfter : negateScore(evalAfter);

  const verdict = classifyMove({ evalBefore, evalAfter, isBest });
  const topAfter = after.lines[0];
  const bestReply =
    !after.terminal && topAfter
      ? {
          uci: topAfter.pvUci[0] || null,
          san: topAfter.pvSan[0] || null,
          pvSan: topAfter.pvSan,
          score: { type: topAfter.score.type, value: topAfter.score.value },
          evalForMover: negateScore(topAfter.score),
        }
      : null;

  return {
    ...move,
    classification: verdict.classification,
    accuracy: verdict.accuracy,
    winDrop: verdict.winDrop,
    cpLoss: verdict.cpLoss,
    isBest,
    bestUci,
    bestSan,
    evalBefore,
    evalAfter,
    evalWhiteBefore,
    evalWhiteAfter,
    terminalAfter: after.terminal,
    winnerAfter: after.winner,
    topLinesBefore: before.lines.map(publicEngineLine),
    topLinesAfter: after.lines.map(publicEngineLine),
    bestReply,
  };
}

/**
 * @param {Array} reviewedMoves
 * @param {string} result
 */
export function summarizeReview(reviewedMoves, result = '*') {
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const accuracies = { white: [], black: [] };

  for (const move of reviewedMoves) {
    const side = move.color === 'w' ? 'white' : 'black';
    if (counts[side][move.classification] !== undefined) {
      counts[side][move.classification] += 1;
    }
    accuracies[side].push(move.accuracy);
  }

  let candidates = reviewedMoves.filter(
    (move) => move.classification === 'blunder' || move.classification === 'mistake',
  );
  if (candidates.length === 0) {
    candidates = reviewedMoves.filter((move) => move.classification === 'inaccuracy');
  }
  if (candidates.length === 0) {
    candidates = reviewedMoves.filter((move) => move.classification !== 'best' && move.winDrop > 0.5);
  }

  let keyMomentPly = null;
  if (candidates.length > 0) {
    keyMomentPly = candidates.reduce((worst, move) => (move.winDrop > worst.winDrop ? move : worst)).ply;
  } else if (reviewedMoves.length > 0) {
    keyMomentPly = reviewedMoves[reviewedMoves.length - 1].ply;
  }

  return {
    accuracy: {
      white: summarizeAccuracy(accuracies.white),
      black: summarizeAccuracy(accuracies.black),
    },
    counts,
    keyMomentPly,
    result,
    totalPlies: reviewedMoves.length,
  };
}

function publicGameMove(move) {
  return {
    ply: move.ply,
    moveNumber: move.moveNumber,
    color: move.color,
    san: move.san,
    uci: move.uci,
    from: move.from,
    to: move.to,
    beforeFen: move.beforeFen,
    afterFen: move.afterFen,
  };
}

/**
 * Full game review. Calls onStart once, onMove for each classified half-move,
 * and onSummary at the end.
 */
export async function reviewGame({
  pgn,
  depth,
  movetimeMs,
  pool,
  maxPgnChars = 120_000,
  maxPlies = 200,
  signal,
  onStart,
  onMove,
  onSummary,
}) {
  throwIfAborted(signal);
  const parsed = parsePgn(pgn, { maxPgnChars, maxPlies });
  const engineName = pool.stats().name;

  onStart?.({
    game: {
      headers: parsed.headers,
      result: parsed.result,
      startFen: parsed.startFen,
      finalFen: parsed.finalFen,
      moves: parsed.moves.map(publicGameMove),
    },
    engine: { name: engineName, depth, multipv: 3 },
    totalPlies: parsed.moves.length,
  });

  const positions = [
    { fen: parsed.startFen, terminal: null, winner: null },
    ...parsed.moves.map((move) => ({
      fen: move.afterFen,
      terminal: move.terminalAfter,
      winner: move.winnerAfter,
    })),
  ];

  let before = await analyzePosition(positions[0], { pool, depth, movetimeMs, signal });
  const reviewedMoves = [];

  for (let index = 0; index < parsed.moves.length; index += 1) {
    throwIfAborted(signal);
    const after = await analyzePosition(positions[index + 1], { pool, depth, movetimeMs, signal });
    throwIfAborted(signal);

    const reviewedMove = buildMoveReview(parsed.moves[index], before, after);
    reviewedMoves.push(reviewedMove);
    onMove?.(reviewedMove);
    before = after;
  }

  const summary = summarizeReview(reviewedMoves, parsed.result);
  onSummary?.(summary);
  return { reviewedMoves, summary };
}
