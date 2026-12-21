import { describe, expect, it } from 'vitest';
import {
  ACCURACY_FORMULA_NOTE,
  CLASSIFICATIONS,
  CLASSIFICATION_CONFIG,
  accuracyFromWinDrop,
  accuracyFromWinPercents,
  classifyMove,
  computeGameAccuracy,
  emptyCounts,
  expectedPoints,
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

  it('documents the accuracy methodology', () => {
    expect(ACCURACY_FORMULA_NOTE).toContain('volatility');
    expect(ACCURACY_FORMULA_NOTE).toContain('harmonic');
  });
});

describe('classifyMove', () => {
  const am = (o = {}) => ({ evalBefore: cp(0), evalAfter: cp(0), isBest: false, ...o });

  it('always labels Stockfish top move as best/excellent family and normalizes loss', () => {
    const result = classifyMove(am({ isBest: true, evalBefore: cp(0), evalAfter: cp(-500) }));
    expect(result.classification).toBe('best');
    expect(result.winDrop).toBe(0);
    expect(result.epLoss).toBe(0);
    expect(result.cpLoss).toBe(0);
    expect(result.accuracy).toBe(100);
  });

  it('applies EP-loss bands (excellent/good/inaccuracy/mistake)', () => {
    expect(classifyMove(am({ evalAfter: cp(-10) })).classification).toBe('excellent');
    expect(classifyMove(am({ evalAfter: cp(-35) })).classification).toBe('good');
    expect(classifyMove(am({ evalAfter: cp(-80) })).classification).toBe('inaccuracy');
    expect(classifyMove(am({ evalAfter: cp(-200) })).classification).toBe('mistake');
  });

  it('does not penalise moves in already-decided positions by raw centipawns', () => {
    // Mate for the opponent: both before and after are 0% expected points.
    const result = classifyMove(am({ evalBefore: mate(-3), evalAfter: mate(-2) }));
    expect(result.classification).toBe('excellent');
    expect(result.winDrop).toBe(0);
    expect(result.accuracy).toBe(100);

    // Lopsided position: -1500cp -> -1400cp is a 1.2cp-equivalent EP change
    // (not a 100cp "mistake" as a raw centipawn model would say).
    const lopsided = classifyMove(am({ evalBefore: cp(-1500), evalAfter: cp(-1400) }));
    expect(lopsided.epLoss).toBeLessThan(0.02);
    expect(lopsided.classification).toBe('excellent');
  });

  it('handles forced moves, book moves, checkmate and label priority', () => {
    expect(classifyMove(am({ legalMoveCount: 1, isBook: true, isCheckmate: true })).classification).toBe('best');
    expect(classifyMove(am({ legalMoveCount: 1, isBook: true, evalAfter: cp(-900) })).classification).toBe('forced');
    expect(classifyMove(am({ isBook: true, isBest: true })).classification).toBe('book');
    expect(classifyMove(am({ isBook: true, evalBefore: cp(0), evalAfter: cp(-5) })).classification).toBe('book');
    // A known trap line that throws away the game is not excused as "book".
    expect(
      classifyMove(am({ isBook: true, evalBefore: cp(0), evalAfter: cp(-300) })).classification,
    ).not.toBe('book');
  });

  it('turns a winning position into a losing one as blunder via material gate or mate', () => {
    const byMaterial = classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-350), materialLost: 3 }));
    expect(byMaterial.classification).toBe('blunder');
    expect(byMaterial.epLoss).toBeGreaterThan(0.2);

    const byMate = classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-350), allowsMate: true }));
    expect(byMate.classification).toBe('blunder');

    const mateAgainst = classifyMove(am({ evalBefore: cp(150), evalAfter: mate(-2) }));
    expect(mateAgainst.classification).toBe('blunder');

    // Same EP loss without material loss or mate allowed stays a mistake.
    expect(classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-350) })).classification).toBe('mistake');
    // Material loss only upgrades moves that exceed the 20% EP threshold.
    expect(
      classifyMove(am({ evalBefore: cp(0), evalAfter: cp(-200), materialLost: 4 })).classification,
    ).toBe('mistake');
  });

  it('flags a Miss only when failing to punish an opponent error from a winning chance', () => {
    const miss = classifyMove(
      am({ evalBefore: cp(400), evalAfter: cp(-30), previousOpponentEpLoss: 0.2 }),
    );
    expect(miss.classification).toBe('miss');
    expect(miss.epLoss).toBeGreaterThan(0.1);

    const noOpponentError = classifyMove(am({ evalBefore: cp(400), evalAfter: cp(-30) }));
    expect(noOpponentError.classification).toBe('mistake');

    const notWinningEnough = classifyMove(
      am({ evalBefore: cp(150), evalAfter: cp(-30), previousOpponentEpLoss: 0.2 }),
    );
    expect(notWinningEnough.classification).not.toBe('miss');

    const stillFine = classifyMove(
      am({ evalBefore: cp(400), evalAfter: cp(100), previousOpponentEpLoss: 0.2 }),
    );
    expect(stillFine.classification).not.toBe('miss');

    // Blunder has priority over Miss when material is actually lost.
    const blunder = classifyMove(
      am({
        evalBefore: cp(400),
        evalAfter: cp(-300),
        previousOpponentEpLoss: 0.2,
        materialLost: 3,
      }),
    );
    expect(blunder.classification).toBe('blunder');
  });

  it('awards Brilliant only for a genuine, sound, critical sacrifice', () => {
    const sacrifice = {
      isSacrifice: true,
      netSacrifice: 3,
      capturedFreeMaterial: false,
    };
    const base = {
      isBest: true,
      evalBefore: cp(150),
      evalAfter: cp(120),
      secondBestEval: cp(100),
      tactics: sacrifice,
      ply: 11,
      previousOpponentEpLoss: 0.02,
      legalMoveCount: 20,
    };
    expect(classifyMove(base).classification).toBe('brilliant');

    // Equal exchange / insufficient sacrifice falls back to Best.
    expect(
      classifyMove({ ...base, tactics: { ...sacrifice, netSacrifice: 0, isSacrifice: false } })
        .classification,
    ).toBe('best');
    expect(
      classifyMove({ ...base, tactics: { ...sacrifice, netSacrifice: 1 } }).classification,
    ).toBe('best');
    // A pawn sac that forces mate is accepted.
    expect(
      classifyMove({
        ...base,
        tactics: { ...sacrifice, netSacrifice: 1 },
        evalAfter: mate(2),
      }).classification,
    ).toBe('brilliant');

    // Already completely winning without the move.
    expect(classifyMove({ ...base, secondBestEval: cp(800) }).classification).not.toBe('brilliant');
    // Moving out of check is not a sacrifice motif.
    expect(classifyMove({ ...base, wasInCheck: true }).classification).not.toBe('brilliant');
    // Queen promotion is never Brilliant.
    expect(
      classifyMove({ ...base, promotion: 'q', evalBefore: cp(0), evalAfter: cp(0) }).classification,
    ).not.toBe('brilliant');
    // Too early in the opening.
    expect(classifyMove({ ...base, ply: 6 }).classification).not.toBe('brilliant');
    // Simple recapture is not Brilliant.
    expect(classifyMove({ ...base, isRecapture: true }).classification).not.toBe('brilliant');
    // Punishing an opponent's blunder is not Brilliant.
    expect(
      classifyMove({ ...base, previousOpponentEpLoss: 0.15 }).classification,
    ).not.toBe('brilliant');
    // Must still be clearly better after the sacrifice.
    expect(
      classifyMove({ ...base, evalAfter: cp(40), evalBefore: cp(40) }).classification,
    ).not.toBe('brilliant');
    // No sacrifice evidence -> Best.
    expect(classifyMove({ ...base, tactics: null }).classification).toBe('best');
  });

  it('awards Great only for a critical, clearly superior only-move', () => {
    const base = {
      isBest: true,
      evalBefore: cp(150),
      evalAfter: cp(120),
      secondBestEval: cp(-200),
      tactics: { isSacrifice: false, netSacrifice: 0, capturedFreeMaterial: false },
      ply: 11,
      legalMoveCount: 20,
    };
    expect(classifyMove(base).classification).toBe('great');

    // Second-best move is nearly as good -> merely Best.
    expect(classifyMove({ ...base, secondBestEval: cp(100) }).classification).toBe('best');
    // No second line information -> cannot prove greatness.
    expect(classifyMove({ ...base, secondBestEval: null }).classification).toBe('best');
    // Free capture is tactics, not Great.
    expect(
      classifyMove({ ...base, tactics: { ...base.tactics, capturedFreeMaterial: true } })
        .classification,
    ).toBe('best');
    // Recapture.
    expect(classifyMove({ ...base, isRecapture: true }).classification).toBe('best');
    // Already winning by +7 without the move.
    expect(classifyMove({ ...base, secondBestEval: cp(750) }).classification).toBe('best');
    // Losing after the move.
    expect(
      classifyMove({ ...base, evalBefore: cp(-50), evalAfter: cp(-150), secondBestEval: cp(-600) })
        .classification,
    ).toBe('best');
    // Escaping check.
    expect(classifyMove({ ...base, wasInCheck: true }).classification).toBe('best');
  });

  it('produces finite accuracy and a known classification for all moves', () => {
    for (const move of [
      am({ isBest: true }),
      am({ evalBefore: cp(300), evalAfter: cp(-300) }),
      am({ evalBefore: mate(4), evalAfter: cp(0) }),
      am({ evalBefore: cp(1000), evalAfter: cp(-1000) }),
    ]) {
      const result = classifyMove(move);
      expect(result.accuracy).toBeGreaterThanOrEqual(0);
      expect(result.accuracy).toBeLessThanOrEqual(100);
      expect(CLASSIFICATIONS).toContain(result.classification);
      expect(Number.isFinite(result.epLoss)).toBe(true);
    }
  });

  it('keeps all tunable thresholds centralized', () => {
    expect(CLASSIFICATION_CONFIG.bands.excellentMaxEpLoss).toBeLessThan(
      CLASSIFICATION_CONFIG.bands.goodMaxEpLoss,
    );
    expect(CLASSIFICATION_CONFIG.bands.goodMaxEpLoss).toBeLessThan(
      CLASSIFICATION_CONFIG.bands.inaccuracyMaxEpLoss,
    );
    expect(CLASSIFICATION_CONFIG.bands.inaccuracyMaxEpLoss).toBeLessThan(
      CLASSIFICATION_CONFIG.bands.mistakeMaxEpLoss,
    );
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

  it('emptyCounts has every classification at zero', () => {
    const counts = emptyCounts();
    expect(Object.keys(counts)).toHaveLength(11);
    for (const key of CLASSIFICATIONS) expect(counts[key]).toBe(0);
  });
});
