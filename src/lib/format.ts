import type { Classification, Color, EngineScore, GameResult, ReviewedMove } from './types';

export const CLASSIFICATION_LABELS: Record<Classification, string> = {
  brilliant: 'Đỉnh cao',
  great: 'Tuyệt vời',
  best: 'Tốt nhất',
  excellent: 'Xuất sắc',
  good: 'Tốt',
  book: 'Lý thuyết',
  forced: 'Bắt buộc',
  inaccuracy: 'Không chính xác',
  mistake: 'Sai lầm',
  miss: 'Bỏ lỡ',
  blunder: 'Sai nghiêm trọng',
};

export const CLASSIFICATION_DESCRIPTIONS: Record<Classification, string> = {
  brilliant: 'Nước đi hay nhất kèm hy sinh quân hợp lý, đem lại lợi thế rõ rệt.',
  great: 'Nước đi hay nhất mang tính quyết định, chỉ có một phương án giữ được ưu thế.',
  best: 'Nước tốt nhất mà Stockfish tìm được.',
  excellent: 'Gần như tốt nhất, gần như không làm mất lợi thế.',
  good: 'Nước hợp lý, chỉ mất một chút lợi thế.',
  book: 'Nước đi nằm trong lý thuyết khai cuộc đã biết.',
  forced: 'Chỉ có một nước hợp lệ duy nhất trong thế cờ.',
  inaccuracy: 'Nước đi chưa chính xác, làm giảm đáng kể lợi thế.',
  mistake: 'Nước đi sai lầm, làm mất lợi thế lớn.',
  miss: 'Bỏ lỡ cơ hội trừng phạt sai lầm của đối thủ.',
  blunder: 'Sai lầm nghiêm trọng, mất quân hoặc để đối thủ thắng nhanh.',
};

/**
 * Display order for legends and move-count summaries. Positive/neutral
 * categories come first, then the error categories from lightest to heaviest.
 */
export const CLASSIFICATION_ORDER: Classification[] = [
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
];

export const CLASSIFICATION_GROUPS: Array<{
  id: 'good' | 'neutral' | 'error';
  label: string;
  items: Classification[];
}> = [
  {
    id: 'good',
    label: 'Tích cực',
    items: ['brilliant', 'great', 'best', 'excellent', 'good'],
  },
  {
    id: 'neutral',
    label: 'Trung tính',
    items: ['book', 'forced'],
  },
  {
    id: 'error',
    label: 'Cần cải thiện',
    items: ['inaccuracy', 'mistake', 'miss', 'blunder'],
  },
];

export const MISTAKE_CLASSIFICATIONS: Classification[] = [
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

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

/** Expected score for White in [0, 100]; used by the evaluation bar and chart. */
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

/** Format Expected Points loss (0..1) as a percentage with one decimal. */
export function formatEpLoss(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const percent = value * 100;
  if (percent > 0 && percent < 0.1) return '<0,1%';
  return `${percent.toFixed(1).replace('.', ',')}%`;
}
