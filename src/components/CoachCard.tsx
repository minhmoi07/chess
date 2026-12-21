import {
  ArrowRight,
  GitBranch,
  KeyRound,
  Lightbulb,
  LoaderCircle,
  MousePointerClick,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { ClassBadge } from './ClassBadge';
import {
  CLASSIFICATION_DESCRIPTIONS,
  formatEpLoss,
  formatEval,
  formatMoveWithNumber,
} from '../lib/format';
import type { EngineLine, ReviewedMove } from '../lib/types';

export interface ExplanationState {
  status: 'loading' | 'done' | 'error';
  text?: string;
  error?: string;
  needsSettings?: boolean;
}

interface MoveCoachCardProps {
  move: ReviewedMove;
  explanation?: ExplanationState;
  llmConfigured: boolean;
  onExplain: () => void;
  onOpenSettings: () => void;
}

function materialText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
}

export function MoveCoachCard({
  move,
  explanation,
  llmConfigured,
  onExplain,
  onOpenSettings,
}: MoveCoachCardProps) {
  const principal = move.topLinesBefore[0];
  const pvSan = (principal?.pvSan ?? [move.bestSan ?? move.san]).slice(0, 7).join(' ');
  const alternativePv = !move.isBest && move.bestReply?.pvSan?.length ? move.bestReply : null;

  return (
    <div className="panel coach-card">
      <div className="coach-top">
        <div className="coach-move">
          <span className={`color-dot ${move.color === 'w' ? 'is-white' : 'is-black'}`} aria-hidden="true" />
          <span className="coach-move-text">{formatMoveWithNumber(move)}</span>
        </div>
        <ClassBadge classification={move.classification} />
      </div>

      <p className="coach-verdict-note">{CLASSIFICATION_DESCRIPTIONS[move.classification]}</p>

      <div className="coach-evals" title="Đánh giá Stockfish trước và sau nước đi (góc nhìn Trắng)">
        <span className="eval-chip">{formatEval(move.evalWhiteBefore)}</span>
        <ArrowRight size={14} strokeWidth={2.3} aria-hidden="true" />
        <span className="eval-chip is-after">{formatEval(move.evalWhiteAfter)}</span>
        <span className="coach-accuracy">Chính xác {move.accuracy.toFixed(1)}%</span>
      </div>

      <div className="coach-metrics">
        <span
          className={`metric-chip ${move.epLoss > 0.05 ? 'is-loss' : ''}`}
          title="Mất lợi thế theo mô hình điểm kỳ vọng (góc nhìn người đi)"
        >
          Mất lợi thế {formatEpLoss(move.epLoss)}
        </span>
        {move.isBook && <span className="metric-chip is-neutral">Lý thuyết khai cuộc</span>}
        {move.legalMoveCount <= 1 && <span className="metric-chip is-neutral">Bắt buộc</span>}
        {move.isSacrifice && <span className="metric-chip is-accent">Có hy sinh quân</span>}
        {move.isRecapture && <span className="metric-chip is-neutral">Đánh trả lại</span>}
        {move.materialLost > 0 && (
          <span className="metric-chip is-loss" title="Thiệt hại quân so với phương án tốt nhất">
            Thiệt {materialText(move.materialLost)} điểm quân
          </span>
        )}
      </div>

      <div className="engine-box">
        <div className="engine-box-head">
          <span className="engine-title">
            <Lightbulb size={15} strokeWidth={2.3} />
            {move.isBest ? 'Stockfish: nước tốt nhất' : 'Stockfish đề xuất'}
          </span>
          {!move.isBest && move.bestSan && <span className="engine-best">{move.bestSan}</span>}
        </div>
        <p className="pv-text">{pvSan}</p>
        {alternativePv && (
          <p className="engine-reply">
            Đối thủ đáp tốt nhất: <strong>{alternativePv.san ?? alternativePv.uci ?? '—'}</strong>
            {alternativePv.pvSan.length > 1 ? ` · ${alternativePv.pvSan.slice(1, 5).join(' ')}` : ''}
          </p>
        )}
      </div>

      <div className="ai-box">
        <div className="ai-head">
          <span className="ai-title">
            <Sparkles size={16} strokeWidth={2.2} />
            AI giải thích
          </span>
          <span className="ai-source">từ dữ liệu Stockfish</span>
        </div>

        {explanation?.status === 'done' && explanation.text && (
          <p className="ai-text">{explanation.text}</p>
        )}

        {explanation?.status === 'loading' && (
          <div className="ai-loading" role="status">
            <LoaderCircle size={17} className="spin" aria-hidden="true" />
            <span>AI đang giải thích...</span>
          </div>
        )}

        {explanation?.status === 'error' && (
          <div className="ai-error" role="alert">
            <p>{explanation.error || 'Không gọi được AI.'}</p>
            <div className="ai-error-actions">
              <button type="button" className="inline-action" onClick={onExplain}>
                <RefreshCw size={14} strokeWidth={2.3} />
                Thử lại
              </button>
              {explanation.needsSettings && (
                <button type="button" className="inline-action" onClick={onOpenSettings}>
                  <KeyRound size={14} strokeWidth={2.3} />
                  Cài đặt AI
                </button>
              )}
            </div>
          </div>
        )}

        {!explanation &&
          (llmConfigured ? (
            <button type="button" className="btn btn-soft btn-block" onClick={onExplain}>
              <Sparkles size={17} strokeWidth={2.2} />
              AI giải thích nước này
            </button>
          ) : (
            <button type="button" className="btn btn-soft btn-block" onClick={onOpenSettings}>
              <KeyRound size={17} strokeWidth={2.2} />
              Kết nối AI để giải thích
            </button>
          ))}

        {(!explanation || explanation.status === 'error') && (
          <p className="ai-note">AI chỉ diễn giải kết quả Stockfish, không tự đánh giá.</p>
        )}
      </div>
    </div>
  );
}

interface PendingCoachCardProps {
  title: string;
  pending: boolean;
  failed?: boolean;
}

export function PendingCoachCard({ title, pending, failed = false }: PendingCoachCardProps) {
  return (
    <div className="panel coach-card coach-pending">
      <div className="coach-top">
        <div className="coach-move">
          <span className="coach-move-text">{title}</span>
        </div>
      </div>
      {pending ? (
        <div className="ai-loading" role="status">
          <LoaderCircle size={17} className="spin" aria-hidden="true" />
          <span>Stockfish đang phân tích nước này...</span>
        </div>
      ) : failed ? (
        <p className="muted-small">Chưa có kết quả Stockfish cho nước này.</p>
      ) : (
        <p className="muted-small">Đang chờ Stockfish...</p>
      )}
    </div>
  );
}

export function EmptyCoachCard({ hint }: { hint?: string }) {
  return (
    <div className="panel coach-card coach-empty">
      <MousePointerClick size={19} strokeWidth={2.1} aria-hidden="true" />
      <p>{hint || 'Chọn một nước đi để xem nhận xét.'}</p>
    </div>
  );
}

interface ExploreCoachCardProps {
  lines: EngineLine[];
  loading: boolean;
  error: string | null;
  depth: number;
  terminalText: string | null;
  sideToMove: 'w' | 'b';
}

export function ExploreCoachCard({
  lines,
  loading,
  error,
  depth,
  terminalText,
  sideToMove,
}: ExploreCoachCardProps) {
  return (
    <div className="panel coach-card explore-card">
      <div className="coach-top">
        <div className="coach-move">
          <GitBranch size={17} strokeWidth={2.3} aria-hidden="true" />
          <span className="coach-move-text">Biến thử</span>
        </div>
        <span className="explore-side">
          {sideToMove === 'w' ? 'Trắng' : 'Đen'} đi · điểm góc nhìn Trắng
        </span>
      </div>

      {terminalText ? (
        <div className="explore-terminal">{terminalText}</div>
      ) : error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : lines.length === 0 ? (
        <div className="ai-loading" role="status">
          <LoaderCircle size={17} className="spin" aria-hidden="true" />
          <span>Stockfish đang phân tích...</span>
        </div>
      ) : (
        <div className="live-lines">
          {lines.map((line, index) => (
            <div className={`live-line ${index === 0 ? 'is-best' : ''}`} key={line.multipv}>
              <span className="live-eval">{formatEval(line.score)}</span>
              <span className="live-pv">{line.pvSan.slice(0, 6).join(' ')}</span>
            </div>
          ))}
          <div className="live-meta">
            {loading && <LoaderCircle size={13} className="spin" aria-hidden="true" />}
            <span>Độ sâu {depth || '—'}</span>
          </div>
        </div>
      )}

      <p className="ai-note">Mũi tên xanh là nước tốt nhất. Đi một nước hợp lệ trên bàn cờ để thử biến khác.</p>
    </div>
  );
}
