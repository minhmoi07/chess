import {
  BadgeCheck,
  BookOpen,
  Check,
  CircleAlert,
  CircleX,
  Flame,
  Gem,
  Lock,
  Star,
  Target,
  TriangleAlert,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CLASSIFICATION_DESCRIPTIONS, CLASSIFICATION_LABELS } from '../lib/format';
import type { Classification } from '../lib/types';

export const CLASS_ICONS: Record<Classification, LucideIcon> = {
  brilliant: Gem,
  great: Flame,
  best: Star,
  excellent: BadgeCheck,
  good: Check,
  book: BookOpen,
  forced: Lock,
  inaccuracy: CircleAlert,
  mistake: TriangleAlert,
  miss: Target,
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
    <span
      className={`class-badge class-${classification}`}
      title={CLASSIFICATION_DESCRIPTIONS[classification]}
    >
      <span className="class-badge-icon" aria-hidden="true">
        <ClassIcon classification={classification} size={13} strokeWidth={2.6} />
      </span>
      {CLASSIFICATION_LABELS[classification]}
    </span>
  );
}

/** Compact colored icon chip shown inside move lists. */
export function MoveMark({ classification }: { classification: Classification }) {
  return (
    <span
      className={`move-mark mark-${classification}`}
      title={`${CLASSIFICATION_LABELS[classification]} — ${CLASSIFICATION_DESCRIPTIONS[classification]}`}
      aria-label={CLASSIFICATION_LABELS[classification]}
      role="img"
    >
      <ClassIcon classification={classification} size={11} strokeWidth={2.9} />
    </span>
  );
}
