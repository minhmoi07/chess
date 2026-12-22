/**
 * Shared win-probability, Expected Points and Accuracy formulas.
 *
 * Move classification itself now lives in ./wintrchess.js, which calls the
 * original WintrChess classification module directly. This file only keeps
 * the Lichess-style evaluation/accuracy helpers used for move accuracy,
 * game accuracy and the evaluation chart.
 */

export const CLASSIFICATIONS = Object.freeze([
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]);

export const CLASSIFICATION_CONFIG = Object.freeze({
  // Lichess win-probability logistic curve, cp clamped to ±1000.
  winPercent: Object.freeze({
    k: 0.00368208,
    cpClamp: 1000,
  }),
  // Stockfish reports WDL as win/draw/loss per 1000 from the side-to-move POV.
  wdl: Object.freeze({
    total: 1000,
  }),
  // Per-move accuracy: Lichess curve + +1 uncertainty bonus, clamped 0..100.
  accuracy: Object.freeze({
    a: 103.1668100711649,
    k: 0.04354415386753951,
    b: -3.166924740191411,
    bonus: 1,
  }),
  // Threshold used only to decide when the coach card shows an informational
  // material-loss chip; classification thresholds belong to WintrChess.
  materialNote: Object.freeze({
    minEpLoss: 0.2,
  }),
});

export const ACCURACY_FORMULA_NOTE =
  'Per-move accuracy uses the Lichess win-probability curve and exponential accuracy formula (+1 uncertainty bonus). Game accuracy is the mean of a volatility-weighted mean and a harmonic mean of per-move accuracies (Lichess style). Engine top moves are normalized to zero loss to avoid search-noise penalties. Move classification is provided by WintrChess.';

export function emptyCounts() {
  const counts = {};
  for (const key of CLASSIFICATIONS) counts[key] = 0;
  return counts;
}

export function negateScore(score) {
  return { type: score.type, value: -score.value };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Convert a Stockfish score (side-to-move POV) to the side-to-move expected
 * score percentage in [0, 100]. Positive mate = side to move delivers mate.
 */
export function winPercent(score) {
  if (!score) return 50;
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }
  const { k, cpClamp } = CLASSIFICATION_CONFIG.winPercent;
  const cp = clamp(score.value, -cpClamp, cpClamp);
  return 100 / (1 + Math.exp(-k * cp));
}

/** Expected points in [0, 1] from a Stockfish WDL triple (side-to-move POV). */
export function expectedPointsFromWdl(wdl) {
  if (!wdl || typeof wdl !== 'object') return null;
  const win = Number(wdl.win);
  const draw = Number(wdl.draw);
  const loss = Number(wdl.loss);
  if (![win, draw, loss].every((value) => Number.isFinite(value) && value >= 0)) return null;
  const total = win + draw + loss;
  if (total <= 0) return null;
  return (win + draw * 0.5) / total;
}

/** Expected points in [0, 1] from the side-to-move POV. */
export function expectedPoints(score, wdl = null) {
  const fromWdl = expectedPointsFromWdl(wdl);
  if (fromWdl !== null) return fromWdl;
  return winPercent(score) / 100;
}

/**
 * Map a score into a centipawn-like scale where mate is large but finite.
 * Informational only; classification thresholds live in WintrChess.
 */
export function scoreToCp(score) {
  if (!score) return 0;
  if (score.type === 'cp') return clamp(score.value, -1000, 1000);
  if (score.value > 0) return 1000 + Math.min(10, score.value);
  if (score.value < 0) return -1000 - Math.min(10, Math.abs(score.value));
  return 0;
}

/** Per-move accuracy from win-percentage points (0..100 scale drop). */
export function accuracyFromWinDrop(winDrop) {
  if (!Number.isFinite(winDrop) || winDrop <= 0) return 100;
  const { a, k, b, bonus } = CLASSIFICATION_CONFIG.accuracy;
  const raw = a * Math.exp(-k * winDrop) + b + bonus;
  return clamp(raw, 0, 100);
}

/** Per-move accuracy from mover-POV win percentages. */
export function accuracyFromWinPercents(before, after) {
  if (after >= before) return 100;
  return accuracyFromWinDrop(before - after);
}

function standardDeviation(values) {
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Lichess-style game accuracy:
 *   - volatility windows (size clamped 2..8) provide weights from the standard
 *     deviation of White's win percentages in the window (clamped 0.5..12);
 *   - each side's accuracy is the mean of its volatility-weighted mean and its
 *     harmonic mean (bad moves are punished by the harmonic mean).
 *
 * Per-move accuracies already include the top-move noise normalization.
 */
export function computeGameAccuracy(reviewedMoves) {
  const result = {
    white: null,
    black: null,
    breakdown: { white: null, black: null },
  };
  if (!Array.isArray(reviewedMoves) || reviewedMoves.length === 0) return result;
  if (!reviewedMoves[0]?.evalWhiteBefore) return result;

  const wins = [winPercent(reviewedMoves[0].evalWhiteBefore)];
  for (const move of reviewedMoves) {
    if (!move?.evalWhiteAfter) return result;
    wins.push(winPercent(move.evalWhiteAfter));
  }

  const windowSize = clamp(Math.floor(reviewedMoves.length / 10), 2, 8);
  const w = Math.min(windowSize, wins.length);
  const windows = [];
  for (let i = 0; i < Math.max(0, w - 2); i += 1) {
    windows.push(wins.slice(0, w));
  }
  for (let i = 0; i + w <= wins.length; i += 1) {
    windows.push(wins.slice(i, i + w));
  }
  const weights = windows.map((values) => clamp(standardDeviation(values), 0.5, 12));

  const totals = {
    white: { weightedSum: 0, weightTotal: 0, inverseSum: 0, count: 0, hasZero: false },
    black: { weightedSum: 0, weightTotal: 0, inverseSum: 0, count: 0, hasZero: false },
  };

  reviewedMoves.forEach((move, index) => {
    const side = move.color === 'w' ? 'white' : 'black';
    let accuracy = Number(move.accuracy);
    if (!Number.isFinite(accuracy)) {
      const drop =
        move.color === 'w'
          ? Math.max(0, wins[index] - wins[index + 1])
          : Math.max(0, wins[index + 1] - wins[index]);
      accuracy = accuracyFromWinDrop(drop);
    }
    accuracy = clamp(accuracy, 0, 100);
    const weight = weights[index] ?? 0.5;
    const bucket = totals[side];
    bucket.weightedSum += accuracy * weight;
    bucket.weightTotal += weight;
    if (accuracy <= 0) bucket.hasZero = true;
    else bucket.inverseSum += 1 / accuracy;
    bucket.count += 1;
  });

  for (const side of ['white', 'black']) {
    const bucket = totals[side];
    if (bucket.count === 0 || bucket.weightTotal === 0) continue;
    const weighted = bucket.weightedSum / bucket.weightTotal;
    // Like Lichess Maths.harmonicMean: one zero-accuracy move makes the
    // harmonic mean zero instead of being artificially floored.
    const harmonic = bucket.hasZero ? 0 : bucket.count / bucket.inverseSum;
    const value = (weighted + harmonic) / 2;
    result[side] = Math.round(value);
    result.breakdown[side] = {
      weighted: round(weighted, 1),
      harmonic: round(harmonic, 1),
      value: round(value, 1),
    };
  }
  return result;
}
