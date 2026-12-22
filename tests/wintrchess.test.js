import { describe, expect, it } from 'vitest';
import { CLASSIFICATIONS as WINTR_CLASSIFICATIONS } from 'wintrchess/classify';
import {
  WINTR_CHESS_VERSION,
  WINTR_LABEL_MAP,
  classifyWithWintrChess,
  rawWinPercentLoss,
  scoreToWhitePov,
  toWintrEngineLines,
} from '../server/review/wintrchess.js';

const cp = (value) => ({ type: 'cp', value });
const mate = (value) => ({ type: 'mate', value });
const line = (score, pvUci, multipv = 1) => ({
  multipv,
  depth: 12,
  score,
  pvUci,
  pvSan: [],
});

describe('WintrChess integration adapter', () => {
  it('pins the integrated library version and maps every emitted label', () => {
    expect(WINTR_CHESS_VERSION).toBe('1.2.12');
    expect(Object.keys(WINTR_LABEL_MAP).sort()).toEqual(
      WINTR_CLASSIFICATIONS.filter((label) => label !== 'risky').sort(),
    );
    expect(WINTR_LABEL_MAP).toMatchObject({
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
  });

  it('normalizes Stockfish scores to White POV for both sides', () => {
    expect(scoreToWhitePov(cp(35), 'w')).toEqual(cp(35));
    expect(scoreToWhitePov(cp(35), 'b')).toEqual(cp(-35));
    expect(scoreToWhitePov(mate(2), 'w')).toEqual(mate(2));
    expect(scoreToWhitePov(mate(2), 'b')).toEqual(mate(-2));
    expect(rawWinPercentLoss(cp(288), cp(507), 'b')).toBeCloseTo(0.1233148, 6);
    expect(rawWinPercentLoss(null, cp(0), 'w')).toBeNull();
  });

  it('converts MultiPV UCI PVs into chessops ContextualMove lines', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const lines = [line(cp(20), ['e1g1', 'e8c8'])];
    const converted = toWintrEngineLines(fen, lines, 'w');
    expect(converted).toHaveLength(1);
    expect(converted[0]).toMatchObject({
      depth: 12,
      index: 1,
      evaluation: { type: 'cp', value: 20 },
    });
    expect(converted[0].moves.map((move) => [move.from, move.to])).toEqual([
      [4, 6],
      [60, 58],
    ]);
  });

  it('uses the live website rule: Forced is checked on the position before the move', () => {
    const move = {
      uci: 'e1d1',
      color: 'w',
      beforeFen: '4k3/8/8/8/8/3p4/4r3/4KR2 w - - 0 1',
      afterFen: '4k3/8/8/8/8/3p4/4r3/3K1R2 b - - 0 1',
    };
    const result = classifyWithWintrChess({
      move,
      beforeLines: [],
      afterLines: [],
      lastWinPercentLoss: null,
      terminalAfter: null,
    });
    expect(result).toMatchObject({ raw: 'forced', classification: 'forced' });
  });

  it('classifies checkmate as Best and opening positions as Theory/Book', () => {
    const mateMove = {
      uci: 'd8h4',
      color: 'b',
      beforeFen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2',
      afterFen: 'rnbqkbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3',
    };
    expect(
      classifyWithWintrChess({
        move: mateMove,
        beforeLines: [],
        afterLines: [],
        terminalAfter: 'checkmate',
      }),
    ).toMatchObject({ raw: 'best', classification: 'best' });

    const e4 = {
      uci: 'e2e4',
      color: 'w',
      beforeFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      afterFen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    };
    const opening = classifyWithWintrChess({
      move: e4,
      beforeLines: [line(cp(20), ['e2e4', 'e7e5'])],
      afterLines: [line(cp(-20), ['e7e5', 'g1f3'])],
      lastWinPercentLoss: null,
      terminalAfter: null,
    });
    expect(opening).toMatchObject({ raw: 'theory', classification: 'book' });
  });

  it('delegates Win% loss bands, Miss and Mistake to WintrChess', () => {
    const move = {
      uci: 'd2d3',
      color: 'w',
      beforeFen: 'rnbqkb1r/pppp1ppp/2n4n/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      afterFen: 'rnbqkb1r/pppp1ppp/2n4n/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq - 0 4',
    };
    const before = [line(cp(400), ['d2d4', 'd7d6']), line(cp(150), ['c2c3', 'd7d6'], 2)];
    const after = [line(cp(-150), ['d7d6'])];
    expect(
      classifyWithWintrChess({
        move,
        beforeLines: before,
        afterLines: after,
        lastWinPercentLoss: 0.2,
      }),
    ).toMatchObject({ raw: 'miss', classification: 'miss' });

    expect(
      classifyWithWintrChess({
        move,
        beforeLines: before,
        afterLines: after,
        lastWinPercentLoss: null,
      }),
    ).toMatchObject({ raw: 'mistake', classification: 'mistake' });
  });

  it('handles terminal draws without crashing the classifier', () => {
    const move = {
      uci: 'h1h5',
      color: 'w',
      beforeFen: '4k3/8/8/8/8/8/8/4K2Q w - - 0 1',
      afterFen: '4k3/8/8/7Q/8/8/8/4K3 b - - 0 1',
    };
    const result = classifyWithWintrChess({
      move,
      beforeLines: [line(cp(900), ['h1h4'])],
      afterLines: [],
      terminalAfter: 'draw',
      depth: 10,
    });
    expect(result.classification).toBe('blunder');
  });
});
