import type {
  EngineLine,
  EngineScore,
  ReviewGame,
  ReviewSummary,
  ReviewedMove,
} from './types';

export type EngineStatus = 'connecting' | 'online' | 'offline';

export class EngineRequestError extends Error {
  code: string;

  constructor(message: string, code = 'ENGINE_ERROR') {
    super(message);
    this.name = 'EngineRequestError';
    this.code = code;
  }
}

export interface AnalysisUpdate {
  fen: string;
  depth: number;
  lines: EngineLine[];
}

export interface AnalysisResult {
  bestmove: string | null;
  depth: number;
  lines: EngineLine[];
}

export interface PlayResult {
  fen: string;
  uci: string;
  san: string | null;
  score: EngineScore | null;
  depth: number;
}

export interface ReviewEngineInfo {
  name: string;
  depth: number;
  multipv: number;
  author?: string;
  nnue?: string;
  classifier?: string;
}

export interface ReviewStartData {
  game: ReviewGame;
  engine: ReviewEngineInfo;
  totalPlies: number;
}

export interface ReviewHandlers {
  onStart?: (data: ReviewStartData) => void;
  onMove?: (move: ReviewedMove) => void;
  onSummary?: (summary: ReviewSummary) => void;
}

export interface AnalyzeOptions {
  depth?: number;
  multipv?: number;
  movetimeMs?: number;
}

interface PendingRequest {
  kind: 'analyze' | 'play' | 'review';
  onUpdate?: (update: AnalysisUpdate) => void;
  onStart?: (data: ReviewStartData) => void;
  onMove?: (move: ReviewedMove) => void;
  onSummary?: (summary: ReviewSummary) => void;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface OpenWaiter {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: number;
}

function createAbortError(): Error {
  const error = new Error('Đã hủy yêu cầu.');
  error.name = 'AbortError';
  return error;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

export function isAbort(error: unknown): boolean {
  return isAbortError(error);
}

/**
 * Browser-side Stockfish client. One WebSocket per tab carries play, live
 * analysis and full PGN review requests. It never talks to any LLM.
 */
export class EngineClient {
  private ws: WebSocket | null = null;
  private status: EngineStatus = 'connecting';
  private statusListeners = new Set<(status: EngineStatus) => void>();
  private pending = new Map<string, PendingRequest>();
  private openWaiters: OpenWaiter[] = [];
  private reconnectTimer: number | null = null;
  private retryCount = 0;
  private closedByUser = false;

  subscribeStatus(listener: (status: EngineStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  connect(): void {
    this.closedByUser = false;
    this.openSocket();
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      try {
        socket.close();
      } catch {
        // ignore
      }
    }
    const error = new EngineRequestError('Đã đóng kết nối.', 'DISCONNECTED');
    this.rejectWaiters(error);
    this.rejectPending(error);
    this.setStatus('offline');
  }

  private setStatus(next: EngineStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) listener(next);
  }

  private openSocket(): void {
    if (this.closedByUser) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
    } catch {
      this.setStatus('offline');
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;
    this.setStatus('connecting');

    socket.addEventListener('open', () => {
      if (this.ws !== socket) return;
      this.retryCount = 0;
      this.setStatus('online');
      const waiters = this.openWaiters.splice(0);
      for (const waiter of waiters) {
        window.clearTimeout(waiter.timer);
        waiter.resolve();
      }
    });

    socket.addEventListener('message', (event) => {
      this.handleMessage(event.data);
    });

    socket.addEventListener('close', () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.setStatus('offline');
      const error = new EngineRequestError(
        'Mất kết nối tới Stockfish. Đang thử kết nối lại...',
        'DISCONNECTED',
      );
      this.rejectWaiters(error);
      this.rejectPending(error);
      this.scheduleReconnect();
    });

    socket.addEventListener('error', () => {
      // The close event that follows performs cleanup and reconnects.
    });
  }

  private scheduleReconnect(): void {
    if (this.closedByUser || this.reconnectTimer !== null) return;
    const delay = Math.min(5000, 700 * 2 ** Math.min(this.retryCount, 3));
    this.retryCount += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private rejectWaiters(error: Error): void {
    const waiters = this.openWaiters.splice(0);
    for (const waiter of waiters) {
      window.clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }

  private rejectPending(error: Error): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) entry.reject(error);
  }

  private waitForOpen(timeoutMs = 6000): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (!this.ws) this.openSocket();
    return new Promise<void>((resolve, reject) => {
      const waiter: OpenWaiter = {
        resolve,
        reject,
        timer: window.setTimeout(() => {
          const index = this.openWaiters.indexOf(waiter);
          if (index >= 0) this.openWaiters.splice(index, 1);
          reject(
            new EngineRequestError(
              'Chưa kết nối được Stockfish. Kiểm tra server rồi thử lại.',
              'DISCONNECTED',
            ),
          );
        }, timeoutMs),
      };
      this.openWaiters.push(waiter);
    });
  }

  private handleMessage(raw: unknown): void {
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(String(raw));
      if (!parsed || typeof parsed !== 'object') return;
      message = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = message.type;
    if (type === 'ready' || type === 'pong') return;
    const id = typeof message.id === 'string' ? message.id : null;
    if (!id) return;
    const request = this.pending.get(id);
    if (!request) return;

    switch (type) {
      case 'analysis':
        request.onUpdate?.({
          fen: String(message.fen),
          depth: Number(message.depth) || 0,
          lines: message.lines as EngineLine[],
        });
        break;
      case 'analysisDone':
        request.resolve(message.result as AnalysisResult);
        break;
      case 'bestmove':
        request.resolve({
          fen: String(message.fen),
          uci: String(message.uci),
          san: typeof message.san === 'string' ? message.san : null,
          score: (message.score as EngineScore | null) ?? null,
          depth: Number(message.depth) || 0,
        } satisfies PlayResult);
        break;
      case 'reviewStart':
        request.onStart?.({
          game: message.game as ReviewGame,
          engine: message.engine as ReviewStartData['engine'],
          totalPlies: Number(message.totalPlies) || 0,
        });
        break;
      case 'reviewMove':
        request.onMove?.(message.move as ReviewedMove);
        break;
      case 'reviewSummary':
        request.onSummary?.(message.summary as ReviewSummary);
        break;
      case 'reviewDone':
        request.resolve(undefined);
        break;
      case 'error':
        request.reject(
          new EngineRequestError(
            typeof message.message === 'string' ? message.message : 'Stockfish gặp lỗi.',
            typeof message.code === 'string' ? message.code : 'ENGINE_ERROR',
          ),
        );
        break;
      default:
        break;
    }
  }

  private request<T>(
    kind: PendingRequest['kind'],
    payload: Record<string, unknown>,
    signal: AbortSignal | undefined,
    handlers: Pick<PendingRequest, 'onUpdate' | 'onStart' | 'onMove' | 'onSummary'>,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }

      const id = generateId();
      let settled = false;
      let onAbort: (() => void) | null = null;

      const cleanup = () => {
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      };
      const settleResolve = (value: T) => {
        if (settled) return;
        settled = true;
        cleanup();
        this.pending.delete(id);
        resolve(value);
      };
      const settleReject = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        this.pending.delete(id);
        reject(error);
      };

      onAbort = () => {
        if (settled) return;
        const socket = this.ws;
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'cancel', id }));
        }
        settleReject(createAbortError());
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      this.pending.set(id, {
        kind,
        ...handlers,
        resolve: (value: unknown) => settleResolve(value as T),
        reject: settleReject,
      });

      void this.waitForOpen()
        .then(() => {
          if (settled) return;
          const socket = this.ws;
          if (!socket || socket.readyState !== WebSocket.OPEN) {
            settleReject(new EngineRequestError('Mất kết nối tới Stockfish.', 'DISCONNECTED'));
            return;
          }
          socket.send(JSON.stringify({ type: kind, id, ...payload }));
        })
        .catch((error: Error) => settleReject(error));
    });
  }

  play(fen: string, level: number, signal?: AbortSignal): Promise<PlayResult> {
    return this.request<PlayResult>('play', { fen, level }, signal, {});
  }

  analyze(
    fen: string,
    options: AnalyzeOptions,
    onUpdate: ((update: AnalysisUpdate) => void) | undefined,
    signal?: AbortSignal,
  ): Promise<AnalysisResult> {
    return this.request<AnalysisResult>('analyze', { fen, ...options }, signal, { onUpdate });
  }

  review(pgn: string, depth: number, handlers: ReviewHandlers, signal?: AbortSignal): Promise<void> {
    return this.request<void>('review', { pgn, depth }, signal, handlers);
  }
}
