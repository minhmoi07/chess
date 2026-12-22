import { describe, expect, it } from 'vitest';
import {
  ACCURACY_FORMULA_NOTE,
  CLASSIFICATIONS,
  CLASSIFICATION_CONFIG,
  accuracyFromWinDrop,
  accuracyFromWinPercents,
  computeGameAccuracy,
  emptyCounts,
  expectedPoints,
  expectedPointsFromWdl,
  negateScore,
  scoreToCp,
  winPercent,
} from '../server/review/classify.js';

const cp = (value) => ({ type: 'cp', value });
const mate = (value) => ({ type: 'mate', value });

describe('winPercent', () => {
  it('gives 50 for equal and handles extreme scores', () => {
    expect(winPercent(cp(0))).toBe(50);
    expect(winPercent(cp(10000))).toBeGreaterThan(97);
    expect(winPercent(cp(-10000))).toBeLessThan(3);
    expect(winPercent(mate(2))).toBe(100);
    expect(winPercent(mate(-2))).toBe(0);
    expect(winPercent(null)).toBe(50);
  });

  it('is symmetric around 50 and expectedPoints is winPercent / 100', () => {
    expect(winPercent(cp(150)) + winPercent(cp(-150))).toBeCloseTo(100, 10);
    expect(expectedPoints(cp(150))).toBeCloseTo(winPercent(cp(150)) / 100, 12);
  });

  it('supports Stockfish WDL expected points and ignores malformed triples', () => {
    expect(expectedPointsFromWdl({ win: 600, draw: 200, loss: 200 })).toBeCloseTo(0.7, 12);
    expect(expectedPointsFromWdl({ win: 0, draw: 0, loss: 0 })).toBeNull();
    expect(expectedPointsFromWdl({ win: -1, draw: 500, loss: 501 })).toBeNull();
    expect(expectedPoints(cp(-500), { win: 600, draw: 200, loss: 200 })).toBeCloseTo(0.7, 12);
    expect(expectedPoints(cp(150), null)).toBeCloseTo(winPercent(cp(150)) / 100, 12);
  });
});

describe('scoreToCp', () => {
  it('clamps centipawns and maps mate to a finite scale', () => {
    expect(scoreToCp(cp(50))).toBe(50);
    expect(scoreToCp(cp(5000))).toBe(1000);
    expect(scoreToCp(mate(3))).toBe(1003);
    expect(scoreToCp(mate(-2))).toBe(-1002);
  });
});

describe('accuracy formulas', () => {
  it('is 100 for no drop and decreases as the drop grows', () => {
    expect(accuracyFromWinDrop(0)).toBe(100);
    expect(accuracyFromWinDrop(10)).toBeLessThan(accuracyFromWinDrop(0));
    expect(accuracyFromWinDrop(30)).toBeLessThan(accuracyFromWinDrop(10));
    expect(accuracyFromWinDrop(200)).toBe(0);
    expect(accuracyFromWinPercents(55, 60)).toBe(100);
    expect(accuracyFromWinPercents(60, 50)).toBeCloseTo(accuracyFromWinDrop(10), 10);
  });

  it('documents the accuracy methodology and keeps config accuracy-only', () => {
    expect(ACCURACY_FORMULA_NOTE).toContain('volatility');
    expect(ACCURACY_FORMULA_NOTE).toContain('harmonic');
    expect(ACCURACY_FORMULA_NOTE).toContain('WintrChess');
    expect(CLASSIFICATION_CONFIG.accuracy.a).toBeGreaterThan(0);
    expect(CLASSIFICATION_CONFIG.materialNote.minEpLoss).toBe(0.2);
  });
});

describe('computeGameAccuracy', () => {
  it('returns nulls for empty or incomplete data', () => {
    expect(computeGameAccuracy([])).toMatchObject({ white: null, black: null });
    expect(computeGameAccuracy(null)).toMatchObject({ white: null, black: null });
    expect(
      computeGameAccuracy([{ color: 'w', accuracy: 90, evalWhiteBefore: cp(0) }]),
    ).toMatchObject({ white: null, black: null });
  });

  it('combines a volatility-weighted mean with a harmonic mean (Lichess style)', () => {
    const moves = [
      { color: 'w', evalWhiteBefore: cp(0), evalWhiteAfter: cp(200), accuracy: 100 },
      { color: 'b', evalWhiteBefore: cp(200), evalWhiteAfter: cp(150), accuracy: 80 },
      { color: 'w', evalWhiteBefore: cp(150), evalWhiteAfter: cp(120), accuracy: 90 },
      { color: 'b', evalWhiteBefore: cp(120), evalWhiteAfter: cp(500), accuracy: 20 },
    ];
    const result = computeGameAccuracy(moves);
    expect(result.white).toBe(97);
    expect(result.black).toBe(30);
    expect(result.breakdown.white).toMatchObject({ weighted: 98.7, harmonic: 94.7, value: 96.7 });
    expect(result.breakdown.black).toMatchObject({ weighted: 28.9, harmonic: 32, value: 30.4 });
  });

  it('punishes blunders through the harmonic mean and is stable on recompute', () => {
    const moves = Array.from({ length: 10 }, (_, index) => ({
      color: index % 2 === 0 ? 'w' : 'b',
      evalWhiteBefore: cp(index % 2 === 0 ? 0 : 50),
      evalWhiteAfter: cp(index % 2 === 0 ? 50 : 0),
      accuracy: index === 4 ? 20 : 100,
    }));
    const first = computeGameAccuracy(moves);
    const second = computeGameAccuracy(moves);
    expect(first).toEqual(second);
    expect(first.white).toBe(70);
    expect(first.black).toBe(100);
    // Not a plain average of per-move accuracy (which would be 84).
    expect(first.white).not.toBe(84);
  });

  it('treats a zero-accuracy move as zero harmonic mean (Lichess style)', () => {
    const result = computeGameAccuracy([
      { color: 'w', evalWhiteBefore: cp(0), evalWhiteAfter: cp(900), accuracy: 100 },
      { color: 'b', evalWhiteBefore: cp(900), evalWhiteAfter: cp(0), accuracy: 60 },
      { color: 'w', evalWhiteBefore: cp(0), evalWhiteAfter: cp(-900), accuracy: 0 },
    ]);
    expect(result.white).toBeGreaterThan(0);
    expect(result.breakdown.white.harmonic).toBe(0);
    expect(result.white).toBeLessThan(100);
  });

  it('handles mate transitions and missing side moves', () => {
    const result = computeGameAccuracy([
      { color: 'w', evalWhiteBefore: cp(0), evalWhiteAfter: mate(2), accuracy: 100 },
      { color: 'b', evalWhiteBefore: mate(2), evalWhiteAfter: cp(500), accuracy: 30 },
    ]);
    expect(result.white).toBe(100);
    expect(result.black).toBe(30);
  });
});

describe('helpers', () => {
  it('negateScore flips sign for cp and mate', () => {
    expect(negateScore(cp(42))).toEqual({ type: 'cp', value: -42 });
    expect(negateScore(mate(-1))).toEqual({ type: 'mate', value: 1 });
  });

  it('emptyCounts has every app classification at zero', () => {
    const counts = emptyCounts();
    expect(Object.keys(counts)).toHaveLength(11);
    for (const key of CLASSIFICATIONS) expect(counts[key]).toBe(0);
  });
});
