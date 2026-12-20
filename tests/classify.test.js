import { describe, expect, it } from 'vitest';
import {
  CLASSIFICATIONS,
  accuracyFromWinDrop,
  classifyMove,
  emptyCounts,
  negateScore,
  summarizeAccuracy,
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

  it('is symmetric around 50', () => {
    expect(winPercent(cp(150)) + winPercent(cp(-150))).toBeCloseTo(100, 10);
  });
});

describe('accuracyFromWinDrop', () => {
  it('is 100 for no drop and decreases as the drop grows', () => {
    expect(accuracyFromWinDrop(0)).toBeCloseTo(100, 0);
    expect(accuracyFromWinDrop(10)).toBeLessThan(accuracyFromWinDrop(0));
    expect(accuracyFromWinDrop(30)).toBeLessThan(accuracyFromWinDrop(10));
    expect(accuracyFromWinDrop(200)).toBe(0);
  });
});

describe('classifyMove', () => {
  const am = (o = {}, f = {}) => ({ evalBefore: cp(0), evalAfter: cp(0), isBest: false, ...o });

  it('always labels Stockfish top move as best', () => {
    const result = classifyMove(am({ isBest: true, evalBefore: cp(0), evalAfter: cp(-500) }));
    expect(result.classification).toBe('best');
    expect(result.winDrop).toBe(0);
  });

  it('applies win-drop thresholds', () => {
    expect(classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-10) })).classification).toBe('excellent');
    expect(classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-35) })).classification).toBe('good');
    expect(classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-80) })).classification).toBe('inaccuracy');
    expect(classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-180) })).classification).toBe('mistake');
    expect(classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-350) })).classification).toBe('blunder');
  });

  it('treats non-best moves in an already-lost position as good', () => {
    const result = classifyMove(am({ evalBefore: mate(-3), evalAfter: mate(-2), isBest: false }));
    expect(result.classification).toBe('good');
    expect(result.winDrop).toBe(0);
  });

  it('flags a missed forced mate as mistake or blunder', () => {
    const stillWinning = classifyMove(am({ evalBefore: mate(3), evalAfter: cp(700), isBest: false }));
    expect(stillWinning.classification).toBe('mistake');
    const thrownAway = classifyMove(am({ evalBefore: mate(2), evalAfter: cp(0), isBest: false }));
    expect(thrownAway.classification).toBe('blunder');
    expect(thrownAway.cpLoss).toBeGreaterThanOrEqual(150);
  });

  it('turns a winning position into a losing one as blunder', () => {
    const result = classifyMove(am({ evalBefore: mate(1), evalAfter: mate(-1), isBest: false }));
    expect(result.classification).toBe('blunder');
  });

  it('produces finite accuracy in [0, 100]', () => {
    for (const move of [
      am({ isBest: true }),
      am({ evalBefore: cp(300), evalAfter: cp(-300) }),
      am({ evalBefore: mate(4), evalAfter: cp(0) }),
    ]) {
      const result = classifyMove(move);
      expect(result.accuracy).toBeGreaterThanOrEqual(0);
      expect(result.accuracy).toBeLessThanOrEqual(100);
      expect(CLASSIFICATIONS).toContain(result.classification);
    }
  });
});

describe('helpers', () => {
  it('negateScore flips sign for cp and mate', () => {
    expect(negateScore(cp(42))).toEqual({ type: 'cp', value: -42 });
    expect(negateScore(mate(-1))).toEqual({ type: 'mate', value: 1 });
  });

  it('emptyCounts has every classification at zero', () => {
    const counts = emptyCounts();
    for (const key of CLASSIFICATIONS) expect(counts[key]).toBe(0);
  });

  it('summarizeAccuracy averages and rounds, null when empty', () => {
    expect(summarizeAccuracy([])).toBeNull();
    expect(summarizeAccuracy(null)).toBeNull();
    expect(summarizeAccuracy([100, 80, 90])).toBe(90);
    expect(summarizeAccuracy([95.2, 65.2])).toBe(80);
  });
});
