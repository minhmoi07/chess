import type { Classification, Color, EngineScore, GameResult, ReviewedMove } from './types';

export const CLASSIFICATION_LABELS: Record<Classification, string> = {
  best: 'Tốt nhất',
  excellent: 'Xuất sắc',
  good: 'Tốt',
  inaccuracy: 'Không chính xác',
  mistake: 'Sai lầm',
  blunder: 'Sai nghiêm trọng',
};

export const CLASSIFICATION_ORDER: Classification[] = [
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
];

/** Chess.com-style glyphs shown next to each reviewed move. */
export const CLASSIFICATION_MARKS: Record<Classification, string> = {
  best: '★',
  excellent: '!!',
  good: '✓',
  inaccuracy: '?!',
  mistake: '!',
  blunder: '!!',
};

export function formatEval(score: EngineScore | null | undefined): string {
  if (!score) return '0.0';
  if (score.type === 'mate') {
    if (score.value === 0) return 'M0';
    return `${score.value > 0 ? '+' : '-'}M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  const abs = Math.abs(pawns);
  const text = abs >= 10 ? abs.toFixed(0) : abs.toFixed(1);
  return `${pawns > 0 ? '+' : '-'}${text}`;
}

/** Expected score for White in [0, 100]; used by the evaluation bar. */
export function whiteWinPercent(score: EngineScore | null | undefined): number {
  if (!score) return 50;
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }
  const cp = Math.max(-1000, Math.min(1000, score.value));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function formatResultLabel(result: GameResult): string {
  switch (result) {
    case '1-0':
      return 'Trắng thắng';
    case '0-1':
      return 'Đen thắng';
    case '1/2-1/2':
      return 'Hòa';
    default:
      return 'Chưa kết thúc';
  }
}

export function formatMoveWithNumber(move: Pick<ReviewedMove, 'moveNumber' | 'color' | 'san'>): string {
  return move.color === 'w' ? `${move.moveNumber}. ${move.san}` : `${move.moveNumber}... ${move.san}`;
}

export function colorName(color: Color): string {
  return color === 'w' ? 'Trắng' : 'Đen';
}

export function displayPlayer(name: string | undefined, fallback: string): string {
  if (!name || name.trim() === '' || name.trim() === '?') return fallback;
  return name.trim();
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${Math.round(value)}%`;
}
