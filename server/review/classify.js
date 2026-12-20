export const CLASSIFICATIONS = Object.freeze([
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
]);

export function emptyCounts() {
  return {
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };
}

export function negateScore(score) {
  return { type: score.type, value: -score.value };
}

/**
 * Convert a Stockfish score (from the point of view of the side to move) into
 * an expected score in [0, 100]. Positive mate = side to move delivers mate.
 * The logistic curve matches Lichess' well-known win-percentage model.
 */
export function winPercent(score) {
  if (!score) return 50;
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }
  const cp = Math.max(-1000, Math.min(1000, score.value));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function accuracyFromWinDrop(winDrop) {
  const drop = Math.max(0, winDrop);
  const raw = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

/**
 * Map a score into a centipawn-like scale where mate is a large but finite
 * advantage. Only used for the informational "cpLoss" field.
 */
export function scoreToCp(score) {
  if (!score) return 0;
  if (score.type === 'cp') return Math.max(-1000, Math.min(1000, score.value));
  if (score.value > 0) return 1000 + Math.min(10, score.value);
  if (score.value < 0) return -1000 - Math.min(10, Math.abs(score.value));
  return 0;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function summarizeAccuracy(values) {
  if (!values || values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return Math.round(total / values.length);
}

/**
 * The classification is decided here — exclusively from Stockfish numbers and
 * whether the played move is Stockfish's first choice. The LLM never gets to
 * promote or demote a move.
 *
 * @param {{evalBefore:{type:'cp'|'mate',value:number}, evalAfter:{type:'cp'|'mate',value:number}, isBest:boolean}} input
 *   Both evaluations are from the perspective of the player who made the move.
 */
export function classifyMove({ evalBefore, evalAfter, isBest }) {
  const winBefore = winPercent(evalBefore);
  const winAfter = winPercent(evalAfter);
  const rawWinDrop = Math.max(0, winBefore - winAfter);
  const missedForcedMate =
    evalBefore.type === 'mate' &&
    evalBefore.value > 0 &&
    !(evalAfter.type === 'mate' && evalAfter.value > 0);

  let classification;
  if (isBest) {
    classification = 'best';
  } else if (missedForcedMate) {
    classification = winAfter >= 85 ? 'mistake' : 'blunder';
  } else if (winBefore <= 0 && winAfter <= 0) {
    // Already lost by force: a non-best try is not "excellent", just understandable.
    classification = 'good';
  } else if (rawWinDrop < 2) {
    classification = 'excellent';
  } else if (rawWinDrop < 5) {
    classification = 'good';
  } else if (rawWinDrop < 10) {
    classification = 'inaccuracy';
  } else if (rawWinDrop < 20) {
    classification = 'mistake';
  } else {
    classification = 'blunder';
  }

  // Stockfish's exact top choice is by definition the reference move: a tiny
  // eval wobble between two separate searches must not lower its accuracy.
  const winDrop = classification === 'best' ? 0 : rawWinDrop;
  const accuracy = classification === 'best' ? 100 : accuracyFromWinDrop(rawWinDrop);
  const cpLoss = Math.max(0, Math.round(scoreToCp(evalBefore) - scoreToCp(evalAfter)));

  return {
    classification,
    winDrop: round(winDrop, 2),
    accuracy: round(accuracy, 1),
    cpLoss: missedForcedMate ? Math.max(cpLoss, 150) : cpLoss,
  };
}
