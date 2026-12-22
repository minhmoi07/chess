import { describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import {
  ReviewInputError,
  START_FEN,
  buildMoveReview,
  parsePgn,
  pvToSan,
  reviewGame,
  summarizeReview,
  uciToSan,
} from '../server/review/review.js';
import {
  ACCURACY_FORMULA_NOTE,
  CLASSIFICATIONS,
  computeGameAccuracy,
} from '../server/review/classify.js';

const cp = (value) => ({ type: 'cp', value });
const mate = (value) => ({ type: 'mate', value });

describe('parsePgn', () => {
  it('parses headers, moves and mate result without a Result header', () => {
    const parsed = parsePgn('[White "An"]\n[Black "Bình"]\n\n1. f3 e5 2. g4 Qh4#');
    expect(parsed.headers).toMatchObject({ White: 'An', Black: 'Bình', Result: '0-1' });
    expect(parsed.result).toBe('0-1');
    expect(parsed.startFen).toBe(START_FEN);
    expect(parsed.moves).toHaveLength(4);
    const last = parsed.moves[3];
    expect(last).toMatchObject({
      ply: 4,
      moveNumber: 2,
      color: 'b',
      san: 'Qh4#',
      uci: 'd8h4',
      from: 'd8',
      to: 'h4',
      terminalAfter: 'checkmate',
      winnerAfter: 'b',
    });
    expect(parsed.moves[2].terminalAfter).toBeNull();
    expect(parsed.finalFen).toBe(parsed.moves[3].afterFen);
  });

  it('honours a header result for unfinished games', () => {
    const parsed = parsePgn('[Result "1-0"]\n\n1. e4 e5 2. Nf3');
    expect(parsed.result).toBe('1-0');
    expect(parsed.headers.Result).toBe('1-0');
  });

  it('resolves a draw position', () => {
    const fen = '8/8/8/4k3/8/8/4K3/8 w - - 0 1';
    const parsed = parsePgn(`[SetUp "1"]\n[FEN "${fen}"]\n\n1. Kd3 *`);
    expect(parsed.moves[0]).toMatchObject({
      san: 'Kd3',
      terminalAfter: 'draw',
      winnerAfter: null,
    });
    expect(parsed.result).toBe('1/2-1/2');
    expect(parsed.headers.Result).toBe('1/2-1/2');
  });

  it('supports SetUp/FEN custom starts', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const parsed = parsePgn(`[SetUp "1"]\n[FEN "${fen}"]\n\n2. Nf3 Nc6 *`);
    expect(parsed.startFen).toBe(fen);
    expect(parsed.moves[0]).toMatchObject({ moveNumber: 2, san: 'Nf3', color: 'w' });
  });

  it('handles castling, en passant and promotion from custom positions', () => {
    const castleFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const castle = parsePgn(`[SetUp "1"]\n[FEN "${castleFen}"]\n\n1. O-O O-O-O 2. Rfe1 *`);
    expect(castle.moves.map((move) => move.san)).toEqual(['O-O', 'O-O-O', 'Rfe1']);
    expect(castle.moves[0].uci).toBe('e1g1');
    expect(castle.moves[1].uci).toBe('e8c8');

    const epFen = '8/8/8/3pP3/8/8/8/4K2k w - d6 0 1';
    const ep = parsePgn(`[SetUp "1"]\n[FEN "${epFen}"]\n\n1. exd6 *`);
    expect(ep.moves[0]).toMatchObject({ san: 'exd6', uci: 'e5d6', captured: 'p' });

    const promoFen = '8/P7/8/8/8/8/8/4K2k w - - 0 1';
    const promo = parsePgn(`[SetUp "1"]\n[FEN "${promoFen}"]\n\n1. a8=Q+ *`);
    expect(promo.moves[0]).toMatchObject({
      san: 'a8=Q+',
      uci: 'a7a8q',
      promotion: 'q',
    });
  });

  it('rejects empty, illegal and oversized PGNs with Vietnamese errors', () => {
    expect(() => parsePgn('   ')).toThrowError(ReviewInputError);
    expect(() => parsePgn('1. e4 e5 2. Ke3')).toThrowError(/PGN không hợp lệ/);
    expect(() => parsePgn('1. e4 e5')).not.toThrow();
    expect(() => parsePgn('1. e4 e5', { maxPlies: 1 })).toThrowError(/vượt giới hạn/);
    expect(() => parsePgn(null)).toThrowError(ReviewInputError);
  });
});

describe('pvToSan and uciToSan', () => {
  it('converts UCI moves to SAN and stops at illegal moves', () => {
    expect(pvToSan(START_FEN, ['e2e4', 'e7e5', 'g1f3'])).toEqual(['e4', 'e5', 'Nf3']);
    expect(pvToSan(START_FEN, ['e2e4', 'e2e4', 'g1f3'])).toEqual(['e4']);
    expect(uciToSan(START_FEN, 'g1f3')).toBe('Nf3');
    expect(uciToSan(START_FEN, 'e2e5')).toBeNull();
  });

  it('converts castling, en passant and promotion', () => {
    const castleFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(pvToSan(castleFen, ['e1g1', 'e8c8'])).toEqual(['O-O', 'O-O-O']);
    const epFen = '8/8/8/3pP3/8/8/8/4K2k w - d6 0 1';
    expect(pvToSan(epFen, ['e5d6'])).toEqual(['exd6']);
    const promoFen = '8/P7/8/8/8/8/8/4K2k w - - 0 1';
    expect(pvToSan(promoFen, ['a7a8q'])).toEqual(['a8=Q+']);
    expect(pvToSan(promoFen, ['a7a8n'])).toEqual(['a8=N']);
  });
});

describe('buildMoveReview', () => {
  const line = (score, pvUci, pvSan, multipv = 1) => ({
    multipv,
    depth: 10,
    score,
    pvUci,
    pvSan,
  });

  it('computes white best move, keeps White perspective and labels book moves', () => {
    const [move] = parsePgn('1. e4 e5').moves;
    const before = {
      terminal: null,
      winner: null,
      lines: [line(cp(35), ['e2e4', 'e7e5'], ['e4', 'e5'])],
    };
    const after = {
      terminal: null,
      winner: null,
      lines: [line(cp(-25), ['g1f3', 'b8c6'], ['Nf3', 'Nc6'])],
    };
    const reviewed = buildMoveReview(move, before, after);
    expect(reviewed.classification).toBe('book');
    expect(reviewed.isBest).toBe(true);
    expect(reviewed.isBook).toBe(true);
    expect(reviewed.bestSan).toBe('e4');
    expect(reviewed.evalBefore).toEqual(cp(35));
    // After e4 it is Black to move with +25 for Black in UCI terms → -25 for White.
    expect(reviewed.evalAfter).toEqual(cp(25));
    expect(reviewed.evalWhiteBefore).toEqual(cp(35));
    expect(reviewed.evalWhiteAfter).toEqual(cp(25));
    expect(reviewed.bestReply).toMatchObject({
      uci: 'g1f3',
      san: 'Nf3',
      score: cp(-25),
      evalForMover: cp(25),
    });
    expect(reviewed.topLinesBefore[0].pvSan).toEqual(['e4', 'e5']);
    expect(reviewed.winDrop).toBe(0);
    expect(reviewed.accuracy).toBe(100);
    expect(reviewed.epLoss).toBe(0);
  });

  it('flips perspectives correctly for Black moves and detects a mating blunder', () => {
    const moves = parsePgn('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6').moves;
    const blackMove = moves[5]; // 3...Nf6?? allows Qxf7#
    const before = {
      terminal: null,
      winner: null,
      lines: [line(cp(50), ['f8c5', 'g1f3'], ['Bc5', 'Nf3'])],
    };
    const after = {
      terminal: null,
      winner: null,
      lines: [line(mate(1), ['h5f7'], ['Qxf7#'])],
    };
    const reviewed = buildMoveReview(blackMove, before, after);
    expect(reviewed.isBest).toBe(false);
    expect(reviewed.evalWhiteBefore).toEqual(cp(-50));
    // Black to move before; after Nf6 White has mate in 1, so from Black's
    // perspective the score is mate -1 and White's perspective is mate +1.
    expect(reviewed.evalAfter).toEqual(mate(-1));
    expect(reviewed.evalWhiteAfter).toEqual(mate(1));
    expect(reviewed.classification).toBe('blunder');
    expect(reviewed.bestSan).toBe('Bc5');
    expect(reviewed.bestReply.evalForMover).toEqual(mate(-1));
    expect(reviewed.bestReply.san).toBe('Qxf7#');
  });

  it('handles a checkmating move as terminal', () => {
    const moves = parsePgn('1. f3 e5 2. g4 Qh4#').moves;
    const move = moves[3];
    const before = {
      terminal: null,
      winner: null,
      lines: [line(mate(1), ['d8h4'], ['Qh4#'])],
    };
    const after = { terminal: 'checkmate', winner: 'b', lines: [] };
    const reviewed = buildMoveReview(move, before, after);
    expect(reviewed.classification).toBe('best');
    expect(reviewed.evalAfter).toEqual(mate(1));
    expect(reviewed.evalWhiteAfter).toEqual(mate(-1));
    expect(reviewed.terminalAfter).toBe('checkmate');
    expect(reviewed.winnerAfter).toBe('b');
    expect(reviewed.bestReply).toBeNull();
    expect(reviewed.accuracy).toBe(100);
  });

  it('evaluates a terminal draw as 0', () => {
    const move = parsePgn('1. e4 e5').moves[0];
    const before = {
      terminal: null,
      winner: null,
      lines: [line(cp(20), ['e2e4'], ['e4'])],
    };
    const reviewed = buildMoveReview(move, before, { terminal: 'draw', winner: null, lines: [] });
    expect(reviewed.evalAfter).toEqual(cp(0));
    expect(reviewed.terminalAfter).toBe('draw');
  });

  it('throws when Stockfish data is missing', () => {
    const move = parsePgn('1. e4').moves[0];
    expect(() =>
      buildMoveReview(move, { terminal: null, lines: [] }, { terminal: 'draw', lines: [] }),
    ).toThrow();
  });

  it('marks only legal moves as Forced through the legal move count', () => {
    const moves = parsePgn('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nh6 4. d3').moves;
    const move = moves[6]; // 4.d3, not a book position
    const before = {
      terminal: null,
      winner: null,
      lines: [line(cp(80), ['d2d4', 'd7d6'], ['d4', 'd6'])],
    };
    const after = {
      terminal: null,
      winner: null,
      lines: [line(cp(-80), ['d7d6'], ['d6'])],
    };
    const forced = buildMoveReview(move, before, after, { legalMoveCount: 1 });
    expect(forced.classification).toBe('forced');
    const normal = buildMoveReview(move, before, after);
    // WintrChess labels a non-top move that loses < 1% Win% as Best.
    expect(normal.classification).toBe('best');
  });

  it('detects a WintrChess Miss when the reply gives back most of the opponent error', () => {
    const moves = parsePgn('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nh6 4. d3').moves;
    const move = moves[6]; // 4.d3
    const before = {
      terminal: null,
      winner: null,
      lines: [
        line(cp(400), ['d2d4', 'd7d6'], ['d4', 'd6']),
        line(cp(150), ['c2c3', 'd7d6'], ['c3', 'd6'], 2),
      ],
    };
    // White POV drops from +400 (~81%) to +150 (~64%): ~17% Win% loss.
    // WintrChess Miss: previous error 20%, reply loses 70–140% of that (14–28%).
    const after = {
      terminal: null,
      winner: null,
      lines: [line(cp(-150), ['d7d6'], ['d6'])],
    };
    const miss = buildMoveReview(move, before, after, { lastWinPercentLoss: 0.2 });
    expect(miss.classificationRaw).toBe('miss');
    expect(miss.classification).toBe('miss');
    const noContext = buildMoveReview(move, before, after);
    expect(noContext.classification).toBe('mistake');
  });
});

describe('summarizeReview', () => {
  const makeMove = (ply, color, classification, accuracy, before, after) => ({
    ply,
    color,
    classification,
    winDrop: 0,
    accuracy,
    evalWhiteBefore: before,
    evalWhiteAfter: after,
  });

  it('counts all 11 classifications and uses the shared accuracy algorithm', () => {
    const moves = [
      makeMove(1, 'w', 'best', 100, cp(0), cp(50)),
      makeMove(2, 'b', 'inaccuracy', 75, cp(50), cp(100)),
      makeMove(3, 'w', 'mistake', 60, cp(100), cp(150)),
      makeMove(4, 'b', 'blunder', 30, cp(150), cp(0)),
      makeMove(5, 'w', 'good', 88, cp(0), cp(-10)),
    ];
    const summary = summarizeReview(moves, '0-1');
    const accuracy = computeGameAccuracy(moves);
    expect(summary.accuracy).toEqual({ white: accuracy.white, black: accuracy.black });
    expect(summary.accuracyBreakdown).toEqual(accuracy.breakdown);
    expect(summary.accuracyNote).toBe(ACCURACY_FORMULA_NOTE);
    expect(summary.counts.white).toMatchObject({ best: 1, mistake: 1, good: 1, blunder: 0 });
    expect(summary.counts.black).toMatchObject({ inaccuracy: 1, blunder: 1, best: 0 });
    for (const key of CLASSIFICATIONS) {
      expect(summary.counts.white[key]).toEqual(expect.any(Number));
      expect(summary.counts.black[key]).toEqual(expect.any(Number));
    }
    expect(summary.keyMomentPly).toBe(4);
    expect(summary.result).toBe('0-1');
    expect(summary.totalPlies).toBe(5);
    // Accuracy numbers are integers in [0, 100].
    for (const side of ['white', 'black']) {
      expect(Number.isInteger(summary.accuracy[side])).toBe(true);
      expect(summary.accuracy[side]).toBeGreaterThanOrEqual(0);
      expect(summary.accuracy[side]).toBeLessThanOrEqual(100);
    }
  });

  it('prefers Miss over Mistake for the key moment and falls back sensibly', () => {
    const missSummary = summarizeReview([
      makeMove(1, 'w', 'mistake', 60, cp(0), cp(0)),
      makeMove(2, 'b', 'miss', 50, cp(0), cp(0)),
    ]);
    expect(missSummary.keyMomentPly).toBe(2);

    const inacc = summarizeReview([
      makeMove(1, 'w', 'best', 100, cp(0), cp(0)),
      makeMove(2, 'b', 'inaccuracy', 70, cp(0), cp(0)),
    ]);
    expect(inacc.keyMomentPly).toBe(2);

    const quiet = summarizeReview([
      makeMove(1, 'w', 'best', 100, cp(0), cp(0)),
      makeMove(2, 'b', 'excellent', 95, cp(0), cp(0)),
    ]);
    expect(quiet.keyMomentPly).toBe(2);

    const empty = summarizeReview([], '*');
    expect(empty.accuracy).toEqual({ white: null, black: null });
    expect(empty.keyMomentPly).toBeNull();
    expect(empty.counts.white).toMatchObject({ brilliant: 0, great: 0, book: 0, forced: 0 });
  });

  it('yields null accuracy when evaluations are missing', () => {
    const summary = summarizeReview([
      { ply: 1, color: 'w', classification: 'best', winDrop: 0, accuracy: 100 },
    ]);
    expect(summary.accuracy).toEqual({ white: null, black: null });
  });
});

describe('reviewGame with a fake engine pool', () => {
  it('streams start, moves and summary in order and skips terminal positions', async () => {
    const pgn = '1. f3 e5 2. g4 Qh4# 0-1';
    const responses = [
      // start position: White to move, best e4
      { lines: [engineLine(1, cp(30), ['e2e4', 'e7e5'], ['e4', 'e5'])] },
      // after 1.f3: Black to move, +80 for Black
      { lines: [engineLine(1, cp(80), ['e7e5', 'b1c3'], ['e5', 'Nc3'])] },
      // after 1...e5: White to move, -20 for White (Nf3 is illegal because the f3 pawn blocks it)
      { lines: [engineLine(1, cp(-20), ['b1c3', 'b8c6'], ['Nc3', 'Nc6'])] },
      // after 2.g4: Black to move, mate in 1
      { lines: [engineLine(1, mate(1), ['d8h4'], ['Qh4#'])] },
    ];
    let call = 0;
    const submit = vi.fn(async () => ({ bestmove: null, depth: 8, lines: responses[call++].lines }));
    const pool = { submit, stats: () => ({ name: 'Fakefish 1' }) };

    const order = [];
    const moves = [];
    let summary = null;
    let start = null;

    const result = await reviewGame({
      pgn,
      depth: 8,
      movetimeMs: 10,
      pool,
      onStart: (data) => {
        order.push('start');
        start = data;
      },
      onMove: (move) => {
        order.push(`move-${move.ply}`);
        moves.push(move);
      },
      onSummary: (data) => {
        order.push('summary');
        summary = data;
      },
    });

    expect(call).toBe(4); // terminal checkmate position is not sent to Stockfish
    expect(order).toEqual(['start', 'move-1', 'move-2', 'move-3', 'move-4', 'summary']);
    expect(start.engine).toEqual({
      name: 'Fakefish 1',
      depth: 8,
      multipv: 3,
      classifier: 'WintrChess 1.2.12',
    });
    expect(start.totalPlies).toBe(4);
    expect(start.game.moves.map((m) => m.san)).toEqual(['f3', 'e5', 'g4', 'Qh4#']);
    // WintrChess classifies 1.f3 as Theory (Barnes Opening), 1...e5 as Best
    // (the engine's top move), 2.g4 as Blunder and Qh4# as Best checkmate.
    expect(moves.map((m) => m.classification)).toEqual(['book', 'best', 'blunder', 'best']);
    expect(moves[2].bestReply.san).toBe('Qh4#');
    expect(moves[3].terminalAfter).toBe('checkmate');
    expect(summary.keyMomentPly).toBe(3);
    expect(summary.result).toBe('0-1');
    expect(result.summary).toBe(summary);
    expect(submit.mock.calls[0][0]).toMatchObject({ fen: START_FEN, depth: 8, multipv: 3, priority: 1 });
  });

  it('includes engine metadata when the pool exposes it', async () => {
    const pgn = '1. e4 e5 0-1';
    const responses = [
      { lines: [engineLine(1, cp(20), ['e2e4'], ['e4'])] },
      { lines: [engineLine(1, cp(-20), ['e7e5'], ['e5'])] },
      { lines: [engineLine(1, cp(15), ['g1f3'], ['Nf3'])] },
    ];
    let call = 0;
    const pool = {
      submit: vi.fn(async () => ({ bestmove: null, depth: 8, lines: responses[call++].lines })),
      stats: () => ({ name: 'Stockfish 19', author: 'the Stockfish developers', nnue: 'nn-test.nnue' }),
    };
    let start = null;
    await reviewGame({
      pgn,
      depth: 8,
      movetimeMs: 10,
      pool,
      onStart: (data) => {
        start = data;
      },
    });
    expect(start.engine).toEqual({
      name: 'Stockfish 19',
      depth: 8,
      multipv: 3,
      classifier: 'WintrChess 1.2.12',
      author: 'the Stockfish developers',
      nnue: 'nn-test.nnue',
    });
  });

  it('stops early when the signal is aborted', async () => {
    const controller = new AbortController();
    const pool = {
      submit: vi.fn(async () => {
        controller.abort();
        return { lines: [engineLine(1, cp(0), ['e2e4'], ['e4'])] };
      }),
      stats: () => ({ name: 'Fakefish' }),
    };
    await expect(
      reviewGame({
        pgn: '1. e4 e5 2. Nf3 Nc6',
        depth: 8,
        movetimeMs: 10,
        pool,
        signal: controller.signal,
        onStart: () => {},
        onMove: () => {},
        onSummary: () => {},
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(pool.submit).toHaveBeenCalledTimes(1);
  });

  it('reuses one Stockfish search when a position repeats', async () => {
    // Knight shuffle returns to the exact same position (only clocks differ).
    const pgn = '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 *';
    const submit = vi.fn(async ({ fen }) => {
      const game = new Chess(fen);
      const moves = game.moves({ verbose: true });
      const move = moves.find((item) => item.from === 'g1' && item.to === 'f3') ?? moves[0];
      const uci = `${move.from}${move.to}${move.promotion || ''}`;
      return {
        bestmove: uci,
        depth: 8,
        lines: [engineLine(1, cp(10), [uci], [move.san])],
      };
    });
    const pool = { submit, stats: () => ({ name: 'Fakefish', workers: 1 }) };
    let summary = null;
    const result = await reviewGame({
      pgn,
      depth: 8,
      movetimeMs: 10,
      pool,
      onSummary: (data) => {
        summary = data;
      },
    });
    // Positions: start, after Nf3, after Nf6, after Ng1, after Ng8 (repeat of
    // start), after Nf3 (repeat of ply 1). Only 4 unique positions need search.
    expect(submit).toHaveBeenCalledTimes(4);
    expect(result.reviewedMoves).toHaveLength(5);
    expect(summary.totalPlies).toBe(5);
  });

  it('reviews a custom-FEN castling move without breaking FEN/SAN handling', async () => {
    const castleFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const pgn = `[SetUp "1"]\n[FEN "${castleFen}"]\n\n1. O-O O-O-O *`;
    const submit = vi.fn(async ({ fen }) => {
      const game = new Chess(fen);
      const moves = game.moves({ verbose: true });
      const castle = moves.find((item) => item.san === 'O-O') ?? moves[0];
      const uci = `${castle.from}${castle.to}`;
      return { bestmove: uci, depth: 8, lines: [engineLine(1, cp(15), [uci], [castle.san])] };
    });
    const pool = { submit, stats: () => ({ name: 'Fakefish', workers: 1 }) };
    const result = await reviewGame({ pgn, depth: 8, movetimeMs: 10, pool });
    expect(result.reviewedMoves.map((move) => move.san)).toEqual(['O-O', 'O-O-O']);
    expect(result.reviewedMoves[0].uci).toBe('e1g1');
    expect(result.reviewedMoves[1].uci).toBe('e8c8');
  });

  it('propagates engine errors without emitting a partial summary', async () => {
    const pool = {
      submit: vi.fn(async () => ({ lines: [] })),
      stats: () => ({ name: 'Fakefish', workers: 1 }),
    };
    const onSummary = vi.fn();
    await expect(
      reviewGame({
        pgn: '1. e4 e5',
        depth: 8,
        movetimeMs: 10,
        pool,
        onSummary,
      }),
    ).rejects.toMatchObject({ code: 'ENGINE_EMPTY' });
    expect(onSummary).not.toHaveBeenCalled();
  });
});

function engineLine(multipv, score, pvUci, pvSan) {
  return { multipv, depth: 8, score, pvUci, pvSan };
}

// Keep Chess import used to guard the custom FEN parser against rule regressions.
describe('chess.js sanity for tests', () => {
  it('validates the custom FEN used above', () => {
    expect(() => new Chess('7k/5Q2/5K2/8/8/8/8/8 w - - 0 1')).not.toThrow();
  });
});
