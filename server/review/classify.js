/**
 * Move classification and accuracy formulas.
 *
 * Stockfish is the only source of evaluations and best moves. All thresholds
 * live in CLASSIFICATION_CONFIG so they can be tuned and tested in one place.
 *
 * Priority order (single label per move):
 *   checkmate -> best
 *   only one legal move -> forced
 *   known opening position -> book
 *   engine top move -> brilliant / great / best
 *   otherwise -> excellent / good / blunder / miss / inaccuracy / mistake
 *               (bands are based on Expected Points lost)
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
  // Chess.com-style Expected Points loss bands (0..1 scale).
  bands: Object.freeze({
    excellentMaxEpLoss: 0.02,
    goodMaxEpLoss: 0.05,
    inaccuracyMaxEpLoss: 0.1,
    mistakeMaxEpLoss: 0.2,
  }),
  // Per-move accuracy: Lichess curve + +1 uncertainty bonus, clamped 0..100.
  accuracy: Object.freeze({
    a: 103.1668100711649,
    k: 0.04354415386753951,
    b: -3.166924740191411,
    bonus: 1,
  }),
  // Shared gate for Brilliant/Great: not already completely winning without
  // this move, not losing after it, not escaping check, no queen promotion.
  critical: Object.freeze({
    stillWinningCp: 700,
  }),
  brilliant: Object.freeze({
    minNetSacrifice: 2, // pawns of net material given up (piece/rook/queen sac)
    minNetSacrificeWithMate: 1, // a pawn sac is accepted when it forces mate
    minEpAfter: 0.6, // must stay clearly better after the sacrifice
    minPly: 7, // not an opening move (full move 4+)
    maxPreviousOpponentEpLoss: 0.1, // don't reward punishing a blunder as brilliant
  }),
  great: Object.freeze({
    secondBestMinEpGap: 0.1, // 2nd-best move must lose at least 10% EP
  }),
  blunder: Object.freeze({
    minMaterialLostPawns: 1, // Chess.com V2: lose material or allow mate
  }),
  miss: Object.freeze({
    minEpLoss: 0.1,
    opponentErrorEpLoss: 0.1,
    hadWinningEp: 0.75,
    maxEpAfter: 0.55,
  }),
});

export const ACCURACY_FORMULA_NOTE =
  'Per-move accuracy uses the Lichess win-probability curve and exponential accuracy formula (+1 uncertainty bonus). Game accuracy is the mean of a volatility-weighted mean and a harmonic mean of per-move accuracies (Lichess style). Engine top moves are normalized to zero loss to avoid search-noise penalties.';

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
 * Convert a Stockfish score (side-to-move POV) to White's expected score
 * percentage in [0, 100]. Positive mate = side to move delivers mate.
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

/** Expected points in [0, 1] from the side-to-move POV. */
export function expectedPoints(score) {
  return winPercent(score) / 100;
}

/**
 * Map a score into a centipawn-like scale where mate is large but finite.
 * Informational only; classification gates use this finite scale.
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

function isMateForMover(score) {
  return Boolean(score && score.type === 'mate' && score.value > 0);
}

/**
 * Classify one move exclusively from Stockfish outputs and static board facts.
 *
 * @param {object} input
 * @param {{type:'cp'|'mate',value:number}} input.evalBefore Mover POV, top line before
 * @param {{type:'cp'|'mate',value:number}} input.evalAfter  Mover POV, after the played move
 * @param {boolean} input.isBest Played move equals Stockfish's top move
 * @param {number} [input.legalMoveCount] Legal moves in the position before
 * @param {boolean} [input.isBook] Resulting position is a known opening position
 * @param {boolean} [input.isCheckmate] Played move checkmates
 * @param {boolean} [input.wasInCheck] Mover was in check before moving
 * @param {string|null} [input.promotion] Promotion piece if any
 * @param {number|null} [input.ply] 1-based half-move number
 * @param {number|null} [input.previousOpponentEpLoss] Opponent's EP loss on previous ply (0..1)
 * @param {{type:'cp'|'mate',value:number}|null} [input.secondBestEval] Mover POV 2nd MultiPV score
 * @param {object|null} [input.tactics] Output of analyzeMoveTactics
 * @param {boolean} [input.isRecapture] Simple recapture of the previous move
 * @param {number} [input.materialLost] Pawns lost vs best line (for Blunder gate)
 * @param {boolean} [input.allowsMate] Move allows a forced mate against mover
 */
export function classifyMove({
  evalBefore,
  evalAfter,
  isBest = false,
  legalMoveCount = 2,
  isBook = false,
  isCheckmate = false,
  wasInCheck = false,
  promotion = null,
  ply = null,
  previousOpponentEpLoss = null,
  secondBestEval = null,
  tactics = null,
  isRecapture = false,
  materialLost = 0,
  allowsMate = false,
}) {
  const cfg = CLASSIFICATION_CONFIG;
  const winBefore = winPercent(evalBefore);
  const winAfter = winPercent(evalAfter);
  const rawWinDrop = Math.max(0, winBefore - winAfter);
  const epBefore = winBefore / 100;
  const epAfter = winAfter / 100;
  // An engine top move is the reference line: search noise between independently
  // analysed positions must not penalize it.
  const topNormalized = Boolean(isBest);
  const effectiveWinDrop = topNormalized ? 0 : rawWinDrop;
  const effectiveEpLoss = effectiveWinDrop / 100;

  const mateAfter = isMateForMover(evalAfter);
  const cpAfter = scoreToCp(evalAfter);
  const epSecond = secondBestEval ? winPercent(secondBestEval) / 100 : null;
  // "Winning anyway" means the mover had a completely winning alternative
  // (the second-best line) without needing this move. When no second line is
  // available, fall back to the top-line score before the move. Using the
  // second line avoids rejecting a mating sacrifice just because the best
  // line itself (which is the sacrifice) ends in mate.
  const winningAnyway = secondBestEval
    ? isMateForMover(secondBestEval) || scoreToCp(secondBestEval) >= cfg.critical.stillWinningCp
    : isMateForMover(evalBefore) || scoreToCp(evalBefore) >= cfg.critical.stillWinningCp;
  const allowsMateEffective =
    allowsMate || (evalAfter?.type === 'mate' && evalAfter.value < 0);

  let classification;

  if (isCheckmate) {
    classification = 'best';
  } else if (legalMoveCount <= 1) {
    classification = 'forced';
  } else if (
    isBook &&
    (isBest || effectiveEpLoss <= cfg.bands.goodMaxEpLoss)
  ) {
    // Opening book only replaces sound theory moves; a "book" line that
    // throws away the position (e.g. a trap line) is still judged normally.
    classification = 'book';
  } else if (isBest) {
    const criticalBase =
      !winningAnyway &&
      !wasInCheck &&
      promotion !== 'q';

    const netSacrifice = Number(tactics?.netSacrifice ?? 0);
    const sacrificeEnough =
      tactics?.isSacrifice === true &&
      (netSacrifice >= cfg.brilliant.minNetSacrifice ||
        (netSacrifice >= cfg.brilliant.minNetSacrificeWithMate && mateAfter));
    const isOpeningMove = ply !== null && ply < cfg.brilliant.minPly;
    const previousOpponentError =
      previousOpponentEpLoss !== null &&
      previousOpponentEpLoss !== undefined &&
      previousOpponentEpLoss >= cfg.brilliant.maxPreviousOpponentEpLoss;

    const brilliant =
      criticalBase &&
      !promotion &&
      !isRecapture &&
      cpAfter > 0 &&
      epAfter >= cfg.brilliant.minEpAfter &&
      sacrificeEnough &&
      !isOpeningMove &&
      !previousOpponentError;

    const great =
      criticalBase &&
      cpAfter >= 0 &&
      !tactics?.capturedFreeMaterial &&
      !isRecapture &&
      secondBestEval !== null &&
      epSecond !== null &&
      epBefore - epSecond >= cfg.great.secondBestMinEpGap;

    classification = brilliant ? 'brilliant' : great ? 'great' : 'best';
  } else if (effectiveEpLoss <= cfg.bands.excellentMaxEpLoss) {
    classification = 'excellent';
  } else if (effectiveEpLoss <= cfg.bands.goodMaxEpLoss) {
    classification = 'good';
  } else if (
    effectiveEpLoss > cfg.bands.mistakeMaxEpLoss &&
    (allowsMateEffective || Number(materialLost) >= cfg.blunder.minMaterialLostPawns)
  ) {
    classification = 'blunder';
  } else if (
    effectiveEpLoss >= cfg.miss.minEpLoss &&
    previousOpponentEpLoss !== null &&
    previousOpponentEpLoss !== undefined &&
    previousOpponentEpLoss >= cfg.miss.opponentErrorEpLoss &&
    epBefore >= cfg.miss.hadWinningEp &&
    epAfter <= cfg.miss.maxEpAfter
  ) {
    classification = 'miss';
  } else if (effectiveEpLoss <= cfg.bands.inaccuracyMaxEpLoss) {
    classification = 'inaccuracy';
  } else {
    classification = 'mistake';
  }

  const accuracy = topNormalized
    ? 100
    : round(accuracyFromWinDrop(rawWinDrop), 1);

  return {
    classification,
    winDrop: round(effectiveWinDrop, 2),
    epLoss: round(effectiveEpLoss, 4),
    accuracy,
    cpLoss: topNormalized
      ? 0
      : Math.max(0, Math.round(scoreToCp(evalBefore) - scoreToCp(evalAfter))),
    winBefore: round(winBefore, 2),
    winAfter: round(winAfter, 2),
    epBefore: round(epBefore, 4),
    epAfter: round(epAfter, 4),
    isBest: Boolean(isBest),
  };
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
    white: { weightedSum: 0, weightTotal: 0, inverseSum: 0, count: 0 },
    black: { weightedSum: 0, weightTotal: 0, inverseSum: 0, count: 0 },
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
    // Guard the harmonic mean against a 0-accuracy move (use 1 as floor).
    bucket.inverseSum += 1 / Math.max(accuracy, 1);
    bucket.count += 1;
  });

  for (const side of ['white', 'black']) {
    const bucket = totals[side];
    if (bucket.count === 0 || bucket.weightTotal === 0) continue;
    const weighted = bucket.weightedSum / bucket.weightTotal;
    const harmonic = bucket.count / bucket.inverseSum;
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
