import { BadgeCheck, Check, CircleAlert, CircleX, Star, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CLASSIFICATION_LABELS, CLASSIFICATION_MARKS } from '../lib/format';
import type { Classification } from '../lib/types';

export const CLASS_ICONS: Record<Classification, LucideIcon> = {
  best: Star,
  excellent: BadgeCheck,
  good: Check,
  inaccuracy: CircleAlert,
  mistake: TriangleAlert,
  blunder: CircleX,
};

export function ClassIcon({
  classification,
  size = 16,
  strokeWidth = 2.4,
}: {
  classification: Classification;
  size?: number;
  strokeWidth?: number;
}) {
  const Icon = CLASS_ICONS[classification];
  return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}

export function ClassBadge({ classification }: { classification: Classification }) {
  return (
    <span className={`class-badge class-${classification}`}>
      <span className={`move-mark mark-${classification}`} aria-hidden="true">
        {CLASSIFICATION_MARKS[classification]}
      </span>
      {CLASSIFICATION_LABELS[classification]}
    </span>
  );
}

/** Chess.com-style glyph chip (★, !!, ✓, ?!, !) shown next to each move. */
export function MoveMark({ classification }: { classification: Classification }) {
  return (
    <span
      className={`move-mark mark-${classification}`}
      title={CLASSIFICATION_LABELS[classification]}
      aria-label={CLASSIFICATION_LABELS[classification]}
    >
      {CLASSIFICATION_MARKS[classification]}
    </span>
  );
}
