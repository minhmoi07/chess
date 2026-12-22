import { Chess } from 'chess.js';
import { EngineError, abortError } from '../engine/pool.js';
import {
  ACCURACY_FORMULA_NOTE,
  CLASSIFICATION_CONFIG,
  accuracyFromWinDrop,
  computeGameAccuracy,
  emptyCounts,
  negateScore,
  scoreToCp,
  winPercent,
} from './classify.js';
import { materialLostByMove } from './tactics.js';
import {
  WINTR_CHESS_VERSION,
  classifyWithWintrChess,
  rawWinPercentLoss,
} from './wintrchess.js';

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
const KEY_MOMENT_PRIORITY = ['blunder', 'miss', 'mistake', 'inaccuracy'];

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

function cloneScore(score) {
  return { type: score.type, value: score.value };
}

function countLegalMoves(fen) {
  try {
    return new Chess(fen).moves().length;
  } catch {
    return 2;
  }
}

function isRecaptureMove(previousMove, move) {
  return Boolean(previousMove && move.captured && previousMove.to === move.to);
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
    ...(line.wdl ? { wdl: { win: line.wdl.win, draw: line.wdl.draw, loss: line.wdl.loss } } : {}),
    pvUci: line.pvUci.slice(0, PV_LIMIT),
    pvSan: line.pvSan.slice(0, PV_LIMIT),
  };
}

async function analyzePosition(position, { pool, depth, movetimeMs, signal }) {
  throwIfAborted(signal);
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
      ...(line.wdl ? { wdl: { win: line.wdl.win, draw: line.wdl.draw, loss: line.wdl.loss } } : {}),
      pvUci: line.pvUci.slice(0, PV_LIMIT),
      pvSan: pvToSan(position.fen, line.pvUci, PV_LIMIT),
    }))
    .filter((line) => line.pvSan.length > 0 && line.pvUci.length > 0)
    .sort((a, b) => a.multipv - b.multipv);

  if (lines.length === 0) {
    throw new EngineError('Stockfish không trả về biến hợp lệ cho thế cờ này.', 'ENGINE_EMPTY');
  }
  return {
    fen: position.fen,
    terminal: null,
    winner: null,
    lines,
    bestmove: result.bestmove || lines[0].pvUci[0] || null,
  };
}

/**
 * Combine Stockfish's analysis of the position before and after a move.
 * Classification is delegated entirely to WintrChess's original classify()
 * module; this function only prepares FEN/UCI/score data, computes the
 * app's Lichess-style accuracy metrics, and keeps the UI metadata.
 */
export function buildMoveReview(move, before, after, context = {}) {
  const linesBefore = Array.isArray(before?.lines) ? before.lines : [];
  const engineBest = before?.bestmove || null;
  const bestLine =
    (engineBest && linesBefore.find((line) => line.pvUci?.[0] === engineBest)) || linesBefore[0];
  if (!bestLine) {
    throw new EngineError('Thiếu dữ liệu Stockfish cho thế cờ trước nước đi.', 'ENGINE_EMPTY');
  }

  const bestUci = engineBest || bestLine.pvUci[0] || null;
  const bestSan = bestLine.pvSan[0] || (bestUci ? uciToSan(move.beforeFen, bestUci) : null) || bestUci;
  const isBest = Boolean(bestUci) && move.uci.toLowerCase() === bestUci.toLowerCase();

  // Before the move the side to move is the mover, so Stockfish's score is
  // already from the mover's perspective.
  const evalBefore = cloneScore(bestLine.score);

  // After the move it is the opponent's turn. Flip the score so both
  // evaluations describe the same player's chances.
  let evalAfter;
  if (after.terminal === 'checkmate') {
    evalAfter = { type: 'mate', value: 1 };
  } else if (after.terminal === 'draw') {
    evalAfter = { type: 'cp', value: 0 };
  } else {
    const topAfter = after.lines?.[0];
    if (!topAfter) {
      throw new EngineError('Thiếu dữ liệu Stockfish cho thế cờ sau nước đi.', 'ENGINE_EMPTY');
    }
    evalAfter = negateScore(topAfter.score);
  }

  const evalWhiteBefore = move.color === 'w' ? evalBefore : negateScore(evalBefore);
  const evalWhiteAfter = move.color === 'w' ? evalAfter : negateScore(evalAfter);

  const topAfter = after.lines?.[0] ?? null;
  const terminalAfter =
    after.terminal || move.terminalAfter || null;
  const isCheckmate = terminalAfter === 'checkmate';
  const legalMoveCount = context.legalMoveCount ?? countLegalMoves(move.beforeFen);
  const previousMove = context.previousMove ?? null;
  const isRecapture = context.isRecapture ?? isRecaptureMove(previousMove, move);
  const lastWinPercentLoss =
    context.lastWinPercentLoss ?? context.previousOpponentEpLoss ?? null;

  // WintrChess decides the move label (original library implementation).
  const wintr = classifyWithWintrChess({
    move,
    beforeLines: linesBefore,
    afterLines: after.lines ?? [],
    lastWinPercentLoss,
    terminalAfter: isCheckmate ? 'checkmate' : terminalAfter === 'draw' ? 'draw' : null,
    depth: before?.depth ?? bestLine.depth ?? 0,
    forced: context.legalMoveCount !== undefined ? context.legalMoveCount <= 1 : undefined,
  });
  const classification = wintr.classification;
  const isBook = classification === 'book';

  // Accuracy metrics stay on the existing Lichess-based formula and are not
  // affected by WintrChess's classification thresholds.
  const winBeforeMover = winPercent(evalBefore);
  const winAfterMover = winPercent(evalAfter);
  const rawWinDrop = Math.max(0, winBeforeMover - winAfterMover);
  const topNormalized = Boolean(isBest);
  const winDrop = topNormalized ? 0 : rawWinDrop;
  const epLoss = winDrop / 100;
  const accuracy = topNormalized
    ? 100
    : Math.round(accuracyFromWinDrop(rawWinDrop) * 10) / 10;
  const cpLoss = topNormalized
    ? 0
    : Math.max(0, Math.round(scoreToCp(evalBefore) - scoreToCp(evalAfter)));
  const currentWinPercentLoss = rawWinPercentLoss(evalWhiteBefore, evalWhiteAfter, move.color);

  let materialLost = context.materialLost ?? 0;
  // Informational only (coach card): material swing of a serious error.
  if (
    context.materialLost === undefined &&
    !isBest &&
    !isCheckmate &&
    epLoss > CLASSIFICATION_CONFIG.materialNote.minEpLoss
  ) {
    const previousFen = context.previousFen ?? previousMove?.beforeFen ?? null;
    materialLost = materialLostByMove({
      fenBefore: move.beforeFen,
      uci: move.uci,
      pvAfter: topAfter?.pvUci ?? [],
      bestPv: bestLine.pvUci ?? [],
      fenPrevious: previousFen,
    });
  }

  const bestReply =
    !after.terminal && topAfter
      ? {
          uci: topAfter.pvUci[0] || null,
          san: topAfter.pvSan[0] || null,
          pvSan: topAfter.pvSan,
          score: cloneScore(topAfter.score),
          evalForMover: negateScore(topAfter.score),
        }
      : null;

  return {
    ...move,
    classification,
    classificationRaw: wintr.raw,
    classificationEngine: `WintrChess ${WINTR_CHESS_VERSION}`,
    accuracy,
    winDrop: Math.round(winDrop * 100) / 100,
    epLoss: Math.round(epLoss * 10000) / 10000,
    cpLoss,
    winBefore: Math.round(winBeforeMover * 100) / 100,
    winAfter: Math.round(winAfterMover * 100) / 100,
    epBefore: Math.round((winBeforeMover / 100) * 10000) / 10000,
    epAfter: Math.round((winAfterMover / 100) * 10000) / 10000,
    winPercentLoss:
      currentWinPercentLoss === null ? null : Math.round(currentWinPercentLoss * 1000000) / 1000000,
    previousOpponentEpLoss:
      lastWinPercentLoss === null ? null : Math.round(Number(lastWinPercentLoss) * 1000000) / 1000000,
    isBest,
    bestUci,
    bestSan,
    evalBefore,
    evalAfter,
    evalWhiteBefore,
    evalWhiteAfter,
    terminalAfter,
    winnerAfter: after.winner,
    topLinesBefore: linesBefore.map(publicEngineLine),
    topLinesAfter: (after.lines ?? []).map(publicEngineLine),
    bestReply,
    isBook: Boolean(isBook),
    legalMoveCount,
    isRecapture: Boolean(isRecapture),
    materialLost: Math.round((Number(materialLost) || 0) * 100) / 100,
    isSacrifice: classification === 'brilliant',
    sacrificeSquares: [],
    sacrificePoisoned: false,
    movedToSafety: false,
  };
}

function pickKeyMoment(reviewedMoves) {
  for (const classification of KEY_MOMENT_PRIORITY) {
    const candidates = reviewedMoves.filter((move) => move.classification === classification);
    if (candidates.length > 0) {
      return candidates.reduce((worst, move) => (move.winDrop > worst.winDrop ? move : worst)).ply;
    }
  }
  const dropped = reviewedMoves.filter((move) => (move.winDrop ?? 0) > 0.5);
  if (dropped.length > 0) {
    return dropped.reduce((worst, move) => (move.winDrop > worst.winDrop ? move : worst)).ply;
  }
  return reviewedMoves.length > 0 ? reviewedMoves[reviewedMoves.length - 1].ply : null;
}

/**
 * Build the game summary: per-side Lichess-style accuracy (volatility-weighted
 * mean combined with a harmonic mean), the complete classification counts for
 * both sides, and the most instructive error moment.
 */
export function summarizeReview(reviewedMoves, result = '*') {
  const counts = { white: emptyCounts(), black: emptyCounts() };

  for (const move of reviewedMoves) {
    const side = move.color === 'w' ? 'white' : 'black';
    if (counts[side][move.classification] !== undefined) {
      counts[side][move.classification] += 1;
    }
  }

  const accuracy = computeGameAccuracy(reviewedMoves);

  return {
    accuracy: {
      white: accuracy.white,
      black: accuracy.black,
    },
    accuracyBreakdown: accuracy.breakdown,
    accuracyNote: ACCURACY_FORMULA_NOTE,
    counts,
    keyMomentPly: pickKeyMoment(reviewedMoves),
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
 * Full game review. Calls onStart once, onMove for each classified half-move
 * in order, and onSummary at the end. Positions are analysed with a bounded
 * pipeline (up to two concurrent engine requests), while moves are still
 * emitted and classified strictly in game order.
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
  const stats = pool.stats() || {};
  const engineName = stats.name || 'Stockfish';

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    throwIfAborted(controller.signal);

    const engine = {
      name: engineName,
      depth,
      multipv: 3,
      classifier: `WintrChess ${WINTR_CHESS_VERSION}`,
    };
    if (stats.author) engine.author = stats.author;
    if (stats.nnue) engine.nnue = stats.nnue;

    onStart?.({
      game: {
        headers: parsed.headers,
        result: parsed.result,
        startFen: parsed.startFen,
        finalFen: parsed.finalFen,
        moves: parsed.moves.map(publicGameMove),
      },
      engine,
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

    const workerCount = Number(stats.workers);
    const concurrency = Math.max(
      1,
      Math.min(2, Number.isFinite(workerCount) && workerCount > 0 ? workerCount : 2),
    );

    const evals = new Array(positions.length).fill(null);
    const reviewedMoves = [];
    let nextMoveIndex = 0;
    // Repeated positions (repetition, transpositions) share one engine search;
    // clocks are ignored for identity, exactly like the opening book.
    const byFen = new Map();
    const positionKey = (fen) => fen.trim().split(/\s+/).slice(0, 4).join(' ');

    for (let start = 0; start < positions.length; start += concurrency) {
      throwIfAborted(controller.signal);
      const end = Math.min(positions.length, start + concurrency);
      const pending = [];
      for (let index = start; index < end; index += 1) {
        throwIfAborted(controller.signal);
        const position = positions[index];
        if (position.terminal) {
          evals[index] = {
            fen: position.fen,
            terminal: position.terminal,
            winner: position.winner,
            lines: [],
          };
          continue;
        }
        const key = positionKey(position.fen);
        let promise = byFen.get(key);
        if (!promise) {
          promise = analyzePosition(position, {
            pool,
            depth,
            movetimeMs,
            signal: controller.signal,
          });
          // Keep a rejection from surfacing before Promise.all receives it.
          promise.catch(() => {});
          byFen.set(key, promise);
        }
        const assign = promise.then((result) => {
          evals[index] = result;
        });
        assign.catch(() => {});
        pending.push(assign);
      }

      if (pending.length > 0) await Promise.all(pending);
      throwIfAborted(controller.signal);

      while (
        nextMoveIndex < parsed.moves.length &&
        evals[nextMoveIndex] &&
        evals[nextMoveIndex + 1]
      ) {
        throwIfAborted(controller.signal);
        const index = nextMoveIndex;
        const move = parsed.moves[index];
        const previousMove = index > 0 ? parsed.moves[index - 1] : null;
        const previousReviewed = index > 0 ? reviewedMoves[index - 1] : null;
        const reviewedMove = buildMoveReview(move, evals[index], evals[index + 1], {
          previousMove,
          previousFen: previousMove ? previousMove.beforeFen : null,
          lastWinPercentLoss: previousReviewed ? previousReviewed.winPercentLoss : null,
        });
        reviewedMoves.push(reviewedMove);
        nextMoveIndex += 1;
        onMove?.(reviewedMove);
      }
    }

    throwIfAborted(controller.signal);
    const summary = summarizeReview(reviewedMoves, parsed.result);
    onSummary?.(summary);
    return { reviewedMoves, summary };
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    signal?.removeEventListener('abort', onParentAbort);
  }
}
