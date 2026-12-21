import { useEffect, useMemo, useRef } from 'react';
import { MoveMark } from './ClassBadge';
import { CLASSIFICATION_LABELS } from '../lib/format';
import type { Classification } from '../lib/types';

export interface MoveListItem {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  classification?: Classification | null;
}

interface MoveListProps {
  moves: MoveListItem[];
  selectedPly?: number | null;
  onSelect?: (ply: number) => void;
  clickable?: boolean;
  autoScroll?: boolean;
  emptyText?: string;
}

interface MoveRow {
  moveNumber: number;
  white?: MoveListItem;
  black?: MoveListItem;
}

export function MoveList({
  moves,
  selectedPly = null,
  onSelect,
  clickable = false,
  autoScroll = true,
  emptyText = 'Nước đi sẽ hiện ở đây.',
}: MoveListProps) {
  const listRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => {
    const result: MoveRow[] = [];
    for (const move of moves) {
      let row = result.find((item) => item.moveNumber === move.moveNumber);
      if (!row) {
        row = { moveNumber: move.moveNumber };
        result.push(row);
      }
      if (move.color === 'w') row.white = move;
      else row.black = move;
    }
    return result;
  }, [moves]);

  useEffect(() => {
    if (!autoScroll) return;
    const container = listRef.current;
    const active = container?.querySelector<HTMLElement>('.move-cell.is-selected');
    if (active && container) {
      const containerRect = container.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.top < containerRect.top || activeRect.bottom > containerRect.bottom) {
        container.scrollTop +=
          activeRect.top - containerRect.top - (containerRect.height - activeRect.height) / 2;
      }
    }
  }, [selectedPly, moves.length, autoScroll]);

  function renderCell(item: MoveListItem | undefined) {
    if (!item) return <span className="move-cell is-empty" aria-hidden="true" />;

    const selected = selectedPly === item.ply;
    const classification = item.classification ?? null;
    const className = [
      'move-cell',
      selected ? 'is-selected' : '',
      clickable ? 'is-clickable' : '',
      classification ? `has-${classification}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const inner = (
      <>
        <span className="move-mark-slot">
          {classification && <MoveMark classification={classification} />}
        </span>
        <span className="move-san">{item.san}</span>
      </>
    );

    if (clickable && onSelect) {
      return (
        <button
          type="button"
          className={className}
          onClick={() => onSelect(item.ply)}
          aria-current={selected ? 'true' : undefined}
          aria-label={`Nước ${item.moveNumber}${item.color === 'w' ? '.' : '...'} ${item.san}${
            classification ? `, ${CLASSIFICATION_LABELS[classification]}` : ''
          }`}
        >
          {inner}
        </button>
      );
    }
    return <span className={className}>{inner}</span>;
  }

  return (
    <div className="move-list" ref={listRef}>
      {rows.length === 0 ? (
        <p className="move-empty">{emptyText}</p>
      ) : (
        rows.map((row) => (
          <div className="move-row" key={row.moveNumber}>
            <span className="move-num">{row.moveNumber}.</span>
            {renderCell(row.white)}
            {renderCell(row.black)}
          </div>
        ))
      )}
    </div>
  );
}
