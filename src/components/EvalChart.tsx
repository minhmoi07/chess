import { useMemo, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import {
  CLASSIFICATION_LABELS,
  formatEval,
  formatMoveWithNumber,
  whiteWinPercent,
} from '../lib/format';
import type { EngineScore, GameMove, ReviewedMove } from '../lib/types';

interface EvalChartProps {
  moves: GameMove[];
  reviewed: Record<number, ReviewedMove>;
  selectedPly: number;
  onSelectPly: (ply: number) => void;
  inProgress?: boolean;
}

const WIDTH = 340;
const HEIGHT = 124;
const PAD_X = 8;
const PAD_TOP = 12;
const PAD_BOTTOM = 10;

interface ChartPoint {
  ply: number;
  win: number;
  score: EngineScore | null;
  move: GameMove | null;
  reviewed: ReviewedMove | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function xForPly(ply: number, totalPlies: number): number {
  const innerWidth = WIDTH - PAD_X * 2;
  const ratio = totalPlies > 0 ? ply / totalPlies : 0;
  return PAD_X + ratio * innerWidth;
}

function yForWin(win: number): number {
  const innerHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  return PAD_TOP + (1 - clamp(win, 0, 100) / 100) * innerHeight;
}

export function EvalChart({
  moves,
  reviewed,
  selectedPly,
  onSelectPly,
  inProgress = false,
}: EvalChartProps) {
  const [hoverPly, setHoverPly] = useState<number | null>(null);
  const totalPlies = moves.length;

  const points = useMemo<ChartPoint[]>(() => {
    if (totalPlies === 0) return [];
    const firstReviewed = reviewed[1] ?? reviewed[moves[0]?.ply ?? 1];
    if (!firstReviewed) return [];
    const result: ChartPoint[] = [
      {
        ply: 0,
        win: whiteWinPercent(firstReviewed.evalWhiteBefore),
        score: firstReviewed.evalWhiteBefore,
        move: null,
        reviewed: null,
      },
    ];
    for (const move of moves) {
      const item = reviewed[move.ply];
      if (!item) break;
      result.push({
        ply: move.ply,
        win: whiteWinPercent(item.evalWhiteAfter),
        score: item.evalWhiteAfter,
        move,
        reviewed: item,
      });
    }
    return result;
  }, [moves, reviewed, totalPlies]);

  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    return points
      .map((point, index) => {
        const px = xForPly(point.ply, totalPlies).toFixed(1);
        const py = yForWin(point.win).toFixed(1);
        return `${index === 0 ? 'M' : 'L'} ${px} ${py}`;
      })
      .join(' ');
  }, [points, totalPlies]);

  const areaPath = useMemo(() => {
    if (points.length < 2) return '';
    const firstX = xForPly(points[0].ply, totalPlies).toFixed(1);
    const lastPoint = points[points.length - 1];
    const lastX = xForPly(lastPoint.ply, totalPlies).toFixed(1);
    const baseline = yForWin(50).toFixed(1);
    return `${linePath} L ${lastX} ${baseline} L ${firstX} ${baseline} Z`;
  }, [linePath, points, totalPlies]);

  const baselineY = yForWin(50);
  const selectedX = totalPlies > 0 ? xForPly(selectedPly, totalPlies) : PAD_X;

  function plyFromClientX(clientX: number, element: HTMLElement): number {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const viewX = ((clientX - rect.left) / rect.width) * WIDTH;
    const ratio = clamp((viewX - PAD_X) / (WIDTH - PAD_X * 2), 0, 1);
    return Math.round(ratio * totalPlies);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const ply = plyFromClientX(event.clientX, event.currentTarget);
    setHoverPly(ply);
  }

  function handlePointerLeave() {
    setHoverPly(null);
  }

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    if (totalPlies === 0) return;
    onSelectPly(plyFromClientX(event.clientX, event.currentTarget));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (totalPlies === 0) return;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = selectedPly - 1;
    else if (event.key === 'ArrowRight') next = selectedPly + 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = totalPlies;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    onSelectPly(clamp(next, 0, totalPlies));
  }

  const activePly = hoverPly ?? selectedPly;
  const activePoint = points.find((point) => point.ply === activePly) ?? null;
  const tooltipX = totalPlies > 0 ? clamp(xForPly(activePly, totalPlies) / WIDTH, 0, 1) : 0;
  const showTooltip = hoverPly !== null || activePly === selectedPly;

  return (
    <div
      className={`eval-chart ${inProgress ? 'is-progress' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label="Biểu đồ lợi thế Stockfish theo nước đi (góc nhìn Trắng)"
      aria-valuemin={0}
      aria-valuemax={totalPlies}
      aria-valuenow={selectedPly}
      aria-valuetext={`Nước ${selectedPly} trên ${totalPlies}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div className="eval-chart-head">
        <span className="eval-chart-title">Biểu đồ đánh giá</span>
        <span className="eval-chart-legend">
          <span className="chart-side-dot is-white" aria-hidden="true" />
          Trắng tốt hơn
          <span className="chart-side-dot is-black" aria-hidden="true" />
          Đen tốt hơn
        </span>
      </div>

      {totalPlies === 0 ? (
        <div className="eval-chart-empty">Ván chưa có nước đi.</div>
      ) : (
        <div className="eval-chart-wrap">
          <svg
            className="eval-chart-svg"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            role="img"
            aria-label="Đường biểu diễn xác suất thắng của Trắng"
          >
            <defs>
              <linearGradient id="eval-chart-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(63, 127, 84, 0.34)" />
                <stop offset="100%" stopColor="rgba(63, 127, 84, 0.04)" />
              </linearGradient>
            </defs>
            <rect
              className="chart-bg"
              x="0"
              y="0"
              width={WIDTH}
              height={HEIGHT}
              rx="12"
            />
            <rect
              className="chart-band-dark"
              x="0"
              y={baselineY}
              width={WIDTH}
              height={HEIGHT - baselineY}
            />
            <line
              className="chart-baseline"
              x1={PAD_X}
              y1={baselineY}
              x2={WIDTH - PAD_X}
              y2={baselineY}
            />
            {areaPath && <path className="chart-area" d={areaPath} />}
            {linePath && <path className="chart-line" d={linePath} />}

            {selectedPly > 0 && selectedPly <= totalPlies && (
              <line
                className="chart-cursor"
                x1={selectedX}
                y1={PAD_TOP - 4}
                x2={selectedX}
                y2={HEIGHT - PAD_BOTTOM + 2}
              />
            )}

            {hoverPly !== null && hoverPly <= totalPlies && activePly !== selectedPly && (
              <line
                className="chart-hover-line"
                x1={xForPly(hoverPly, totalPlies)}
                y1={PAD_TOP - 4}
                x2={xForPly(hoverPly, totalPlies)}
                y2={HEIGHT - PAD_BOTTOM + 2}
              />
            )}

            {points.map((point) => {
              if (!point.reviewed) return null;
              const classification = point.reviewed.classification;
              const isActive = point.ply === activePly;
              return (
                <circle
                  key={point.ply}
                  className={`chart-dot mark-${classification} ${isActive ? 'is-active' : ''}`}
                  cx={xForPly(point.ply, totalPlies)}
                  cy={yForWin(point.win)}
                  r={isActive ? 4.4 : 2.6}
                />
              );
            })}
          </svg>

          {showTooltip && totalPlies > 0 && (
            <div
              className={`chart-tooltip ${tooltipX > 0.68 ? 'is-right' : ''}`}
              style={{ left: `${tooltipX * 100}%` }}
              role="status"
            >
              {activePly === 0 ? (
                <>
                  <span className="chart-tooltip-move">Bắt đầu</span>
                  <span className="chart-tooltip-eval">
                    {formatEval(activePoint?.score ?? null)}
                  </span>
                </>
              ) : activePoint?.reviewed && activePoint.move ? (
                <>
                  <span className="chart-tooltip-move">
                    {formatMoveWithNumber(activePoint.move)}
                  </span>
                  <span
                    className={`chart-tooltip-class class-${activePoint.reviewed.classification}`}
                  >
                    {CLASSIFICATION_LABELS[activePoint.reviewed.classification]}
                  </span>
                  <span className="chart-tooltip-eval">
                    {formatEval(activePoint.reviewed.evalWhiteAfter)}
                  </span>
                </>
              ) : (
                <>
                  <span className="chart-tooltip-move">Nước {activePly}</span>
                  <span className="chart-tooltip-class">Chưa phân tích</span>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {inProgress && points.length < totalPlies + 1 && (
        <p className="eval-chart-progress">
          Đang cập nhật {Math.max(0, points.length - 1)}/{totalPlies} nước…
        </p>
      )}
    </div>
  );
}
