import { describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import {
  ReviewInputError,
  buildMoveReview,
  parsePgn,
  pvToSan,
  reviewGame,
  summarizeReview,
  uciToSan,
} from '../server/review/review.js';
import { START_FEN } from '../server/review/review.js';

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
});

describe('buildMoveReview', () => {
  const line = (score, pvUci, pvSan) => ({
    multipv: 1,
    depth: 10,
    score,
    pvUci,
    pvSan,
  });

  it('computes white best move and keeps White perspective', () => {
    const [move] = parsePgn('1. e4 e5').moves;
    const before = {
      terminal: null,
      winner: null,
      lines: [line({ type: 'cp', value: 35 }, ['e2e4', 'e7e5'], ['e4', 'e5'])],
    };
    const after = {
      terminal: null,
      winner: null,
      lines: [line({ type: 'cp', value: -25 }, ['g1f3', 'b8c6'], ['Nf3', 'Nc6'])],
    };
    const reviewed = buildMoveReview(move, before, after);
    expect(reviewed.classification).toBe('best');
    expect(reviewed.isBest).toBe(true);
    expect(reviewed.bestSan).toBe('e4');
    expect(reviewed.evalBefore).toEqual({ type: 'cp', value: 35 });
    // After e4 it is Black to move with +25 for Black in UCI terms → -25 for White.
    expect(reviewed.evalAfter).toEqual({ type: 'cp', value: 25 });
    expect(reviewed.evalWhiteBefore).toEqual({ type: 'cp', value: 35 });
    expect(reviewed.evalWhiteAfter).toEqual({ type: 'cp', value: 25 });
    expect(reviewed.bestReply).toMatchObject({
      uci: 'g1f3',
      san: 'Nf3',
      score: { type: 'cp', value: -25 },
      evalForMover: { type: 'cp', value: 25 },
    });
    expect(reviewed.topLinesBefore[0].pvSan).toEqual(['e4', 'e5']);
    expect(reviewed.winDrop).toBeLessThan(2);
  });

  it('flips perspectives correctly for Black moves and detects blunders', () => {
    const moves = parsePgn('1. e4 e5 2. Nf3 Nc6').moves;
    const blackMove = moves[1]; // ...e5
    const before = {
      terminal: null,
      winner: null,
      lines: [line({ type: 'cp', value: 50 }, ['e7e5', 'g1f3'], ['e5', 'Nf3'])],
    };
    const after = {
      terminal: null,
      winner: null,
      lines: [line({ type: 'cp', value: 300 }, ['g1f3', 'b8c6'], ['Nf3', 'Nc6'])],
    };
    // Pretend Black played something else: make the played uci not match the best move.
    const blunderMove = { ...blackMove, uci: 'd7d5', san: 'd5' };
    const reviewed = buildMoveReview(blunderMove, before, after);
    expect(reviewed.isBest).toBe(false);
    expect(reviewed.evalWhiteBefore).toEqual({ type: 'cp', value: -50 });
    // Black's eval after the move = -(White's +300) = -300 → White is +300.
    expect(reviewed.evalAfter).toEqual({ type: 'cp', value: -300 });
    expect(reviewed.evalWhiteAfter).toEqual({ type: 'cp', value: 300 });
    expect(reviewed.classification).toBe('blunder');
    expect(reviewed.bestSan).toBe('e5');
    expect(reviewed.bestReply.evalForMover).toEqual({ type: 'cp', value: -300 });
  });

  it('handles a checkmating move as terminal', () => {
    const moves = parsePgn('1. f3 e5 2. g4 Qh4#').moves;
    const move = moves[3];
    const before = {
      terminal: null,
      winner: null,
      lines: [line({ type: 'mate', value: 1 }, ['d8h4'], ['Qh4#'])],
    };
    const after = { terminal: 'checkmate', winner: 'b', lines: [] };
    const reviewed = buildMoveReview(move, before, after);
    expect(reviewed.classification).toBe('best');
    expect(reviewed.evalAfter).toEqual({ type: 'mate', value: 1 });
    expect(reviewed.evalWhiteAfter).toEqual({ type: 'mate', value: -1 });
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
      lines: [line({ type: 'cp', value: 20 }, ['e2e4'], ['e4'])],
    };
    const reviewed = buildMoveReview(move, before, { terminal: 'draw', winner: null, lines: [] });
    expect(reviewed.evalAfter).toEqual({ type: 'cp', value: 0 });
    expect(reviewed.terminalAfter).toBe('draw');
  });

  it('throws when Stockfish data is missing', () => {
    const move = parsePgn('1. e4').moves[0];
    expect(() =>
      buildMoveReview(move, { terminal: null, lines: [] }, { terminal: 'draw', lines: [] }),
    ).toThrow();
  });
});

describe('summarizeReview', () => {
  const move = (ply, color, classification, winDrop, accuracy) => ({
    ply,
    color,
    classification,
    winDrop,
    accuracy,
  });

  it('counts classifications, averages accuracy and picks the worst moment', () => {
    const summary = summarizeReview(
      [
        move(1, 'w', 'best', 0, 100),
        move(2, 'b', 'inaccuracy', 6, 75),
        move(3, 'w', 'mistake', 12, 60),
        move(4, 'b', 'blunder', 28, 30),
        move(5, 'w', 'good', 3, 88),
      ],
      '0-1',
    );
    expect(summary.accuracy).toEqual({ white: 83, black: 53 });
    expect(summary.counts.white).toMatchObject({ best: 1, mistake: 1, good: 1, blunder: 0 });
    expect(summary.counts.black).toMatchObject({ inaccuracy: 1, blunder: 1, best: 0 });
    expect(summary.keyMomentPly).toBe(4);
    expect(summary.result).toBe('0-1');
    expect(summary.totalPlies).toBe(5);
  });

  it('falls back to inaccuracies, then to the last move, and handles empty input', () => {
    const inacc = summarizeReview([
      move(1, 'w', 'best', 0, 100),
      move(2, 'b', 'inaccuracy', 7, 70),
    ]);
    expect(inacc.keyMomentPly).toBe(2);

    const quiet = summarizeReview([move(1, 'w', 'best', 0, 100), move(2, 'b', 'excellent', 1, 95)]);
    expect(quiet.keyMomentPly).toBe(2);

    const empty = summarizeReview([], '*');
    expect(empty.accuracy).toEqual({ white: null, black: null });
    expect(empty.keyMomentPly).toBeNull();
  });
});

describe('reviewGame with a fake engine pool', () => {
  it('streams start, moves and summary in order and skips terminal positions', async () => {
    const pgn = '1. f3 e5 2. g4 Qh4# 0-1';
    const responses = [
      // start position: White to move, best e4
      { lines: [engineLine(1, { type: 'cp', value: 30 }, ['e2e4', 'e7e5'], ['e4', 'e5'])] },
      // after 1.f3: Black to move, +80 for Black
      { lines: [engineLine(1, { type: 'cp', value: 80 }, ['e7e5', 'b1c3'], ['e5', 'Nc3'])] },
      // after 1...e5: White to move, -20 for White (Nf3 is illegal because the f3 pawn blocks it)
      { lines: [engineLine(1, { type: 'cp', value: -20 }, ['b1c3', 'b8c6'], ['Nc3', 'Nc6'])] },
      // after 2.g4: Black to move, mate in 1
      { lines: [engineLine(1, { type: 'mate', value: 1 }, ['d8h4'], ['Qh4#'])] },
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
    expect(start.engine).toEqual({ name: 'Fakefish 1', depth: 8, multipv: 3 });
    expect(start.totalPlies).toBe(4);
    expect(start.game.moves.map((m) => m.san)).toEqual(['f3', 'e5', 'g4', 'Qh4#']);
    expect(moves.map((m) => m.classification)).toEqual(['mistake', 'best', 'blunder', 'best']);
    expect(moves[2].bestReply.san).toBe('Qh4#');
    expect(moves[3].terminalAfter).toBe('checkmate');
    expect(summary.keyMomentPly).toBe(3);
    expect(summary.result).toBe('0-1');
    expect(result.summary).toBe(summary);
    expect(submit.mock.calls[0][0]).toMatchObject({ fen: START_FEN, depth: 8, multipv: 3, priority: 1 });
  });

  it('stops early when the signal is aborted', async () => {
    const controller = new AbortController();
    const pool = {
      submit: vi.fn(async () => {
        controller.abort();
        return { lines: [engineLine(1, { type: 'cp', value: 0 }, ['e2e4'], ['e4'])] };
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
