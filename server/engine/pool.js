import { spawn } from 'node:child_process';
import { accessSync, constants as fsConstants } from 'node:fs';
import readline from 'node:readline';
import { PositionCache } from '../review/cache.js';
import { parseBestmove, parseInfoLine, parseUciOptionLine, toEngineLine } from './uci.js';

export class EngineError extends Error {
  constructor(message, code = 'ENGINE_ERROR') {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

export class EngineBusyError extends EngineError {
  constructor(message = 'Stockfish đang bận, vui lòng thử lại sau ít phút.') {
    super(message, 'ENGINE_BUSY');
    this.name = 'EngineBusyError';
  }
}

export function abortError(message = 'Đã hủy yêu cầu.') {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function sortedLines(ctx) {
  return [...ctx.lines.values()].sort((a, b) => a.multipv - b.multipv);
}

function normalizeUci(uci) {
  if (typeof uci !== 'string') return '';
  return uci.toLowerCase();
}

/**
 * Keep the engine's own bestmove on the first line even if an incomplete
 * search only reported a subset of MultiPV lines, and renumber lines densely.
 */
function finalizeLines(lines, bestmove) {
  if (lines.length === 0) return lines;
  const ordered = [...lines];
  const target = normalizeUci(bestmove);
  if (target) {
    const index = ordered.findIndex((line) => normalizeUci(line.pvUci?.[0]) === target);
    if (index > 0) {
      const [match] = ordered.splice(index, 1);
      ordered.unshift(match);
    }
  }
  return ordered.map((line, index) => ({ ...line, multipv: index + 1 }));
}

function cloneResult(result) {
  return {
    lines: result.lines.map((line) => ({
      multipv: line.multipv,
      depth: line.depth,
      score: { type: line.score.type, value: line.score.value },
      ...(line.wdl ? { wdl: { win: line.wdl.win, draw: line.wdl.draw, loss: line.wdl.loss } } : {}),
      pvUci: [...line.pvUci],
      pvSan: [...(line.pvSan || [])],
      ...(line.nodes !== undefined ? { nodes: line.nodes } : {}),
      ...(line.nps !== undefined ? { nps: line.nps } : {}),
    })),
    bestmove: result.bestmove,
    ponder: result.ponder,
    depth: result.depth,
  };
}

/**
 * One persistent Stockfish process. A worker runs exactly one search at a time;
 * EnginePool is responsible for scheduling.
 */
export class StockfishWorker {
  constructor({ binary, threads, hashMB, label = 0, timeoutExtraMs = 8000 }) {
    this.binary = binary;
    this.threads = threads;
    this.hashMB = hashMB;
    this.label = label;
    this.timeoutExtraMs = timeoutExtraMs;
    this.proc = null;
    this.rl = null;
    this.alive = false;
    this.ready = false;
    this.exited = true;
    this.current = null;
    this.waiters = [];
    this.name = null;
    this.author = null;
    this.options = {};
    this.nnue = null;
    this.stderrTail = '';
  }

  async start() {
    this.exited = false;
    this.alive = true;
    this.name = null;
    this.author = null;
    this.options = {};
    this.nnue = null;
    this.stderrTail = '';
    const proc = spawn(this.binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;

    this.rl = readline.createInterface({ input: proc.stdout });
    this.rl.on('line', (line) => this._onLine(line));
    proc.stderr.on('data', (chunk) => {
      this.stderrTail = (this.stderrTail + chunk.toString()).slice(-1200);
    });
    proc.on('error', (error) => {
      const message =
        error.code === 'ENOENT'
          ? `Không tìm thấy Stockfish tại ${this.binary}. Chạy: npm run install:engine`
          : `Không khởi động được Stockfish: ${error.message}`;
      this._handleExit(new EngineError(message, 'ENGINE_START_FAILED'));
    });
    proc.on('exit', (code, signal) => {
      const detail = signal ? `tín hiệu ${signal}` : `mã ${code}`;
      this._handleExit(new EngineError(`Stockfish dừng bất thường (${detail}).`, 'ENGINE_CRASHED'));
    });

    try {
      const uciWait = this._waitFor((line) => line === 'uciok', 15_000, 'Stockfish không phản hồi lệnh uci.');
      this._send('uci');
      await uciWait;

      this._send(`setoption name Threads value ${this.threads}`);
      this._send(`setoption name Hash value ${this.hashMB}`);
      this._send('setoption name MultiPV value 1');
      this._send('setoption name Skill Level value 20');
      // Stockfish exposes WDL (win/draw/loss per 1000) for every PV. Keep it
      // alongside cp/mate so the client can inspect model-independent chances.
      if ('UCI_ShowWDL' in this.options) {
        this._send('setoption name UCI_ShowWDL value true');
      }

      const readyWait = this._waitFor((line) => line === 'readyok', 25_000, 'Stockfish không sẵn sàng.');
      this._send('isready');
      await readyWait;
      const evalFile = this.options.EvalFile;
      this.nnue = typeof evalFile === 'string' && /\.nnue$/i.test(evalFile) ? evalFile : null;
      this.ready = true;
    } catch (error) {
      this.kill();
      throw error;
    }
    return this;
  }

  _waitFor(predicate, timeoutMs, message) {
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new EngineError(message, 'ENGINE_TIMEOUT'));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  _resolveWaiter(line) {
    const index = this.waiters.findIndex((waiter) => waiter.predicate(line));
    if (index < 0) return false;
    const [waiter] = this.waiters.splice(index, 1);
    clearTimeout(waiter.timer);
    waiter.resolve(line);
    return true;
  }

  _rejectWaiters(error) {
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }

  _send(command) {
    if (!this.alive || !this.proc || !this.proc.stdin.writable) {
      throw new EngineError('Stockfish không còn kết nối.', 'ENGINE_CRASHED');
    }
    this.proc.stdin.write(`${command}\n`);
  }

  _safeSend(command) {
    try {
      this._send(command);
      return true;
    } catch {
      return false;
    }
  }

  _onLine(line) {
    if (line.startsWith('id name ')) {
      this.name = line.slice('id name '.length).trim();
    } else if (line.startsWith('id author ')) {
      this.author = line.slice('id author '.length).trim();
    } else if (line.startsWith('option name ')) {
      const option = parseUciOptionLine(line);
      if (option) this.options[option.name] = option.default;
    } else if (line.startsWith('info string NNUE evaluation using ')) {
      const file = line.slice('info string NNUE evaluation using '.length).trim().split(/\s+/)[0];
      if (file && /\.nnue$/i.test(file)) this.nnue = file;
    }

    if (this._resolveWaiter(line)) return;

    const ctx = this.current;
    if (!ctx || ctx.done) return;

    if (line.startsWith('info ')) {
      const parsed = parseInfoLine(line);
      if (!parsed || parsed.depth === null) return;
      const engineLine = toEngineLine(parsed);
      if (!engineLine || engineLine.pvUci.length === 0) return;
      const previous = ctx.lines.get(engineLine.multipv);
      // Ignore a stale, shallower report if one ever arrives out of order.
      if (previous && previous.depth > engineLine.depth) return;
      ctx.lines.set(engineLine.multipv, engineLine);
      this._scheduleUpdate(ctx);
      return;
    }

    if (line.startsWith('bestmove')) {
      const best = parseBestmove(line);
      if (ctx.forceError) {
        this._finish(ctx, ctx.forceError);
      } else if (ctx.cancelRequested) {
        this._finish(ctx, abortError());
      } else {
        this._finish(ctx, null, best);
      }
    }
  }

  _scheduleUpdate(ctx) {
    if (!ctx.job.onUpdate || ctx.done) return;
    const emit = () => {
      ctx.emitTimer = null;
      if (ctx.done || !ctx.job.onUpdate) return;
      ctx.lastEmit = Date.now();
      const lines = sortedLines(ctx);
      const depth = lines.reduce((max, item) => Math.max(max, item.depth), 0);
      try {
        ctx.job.onUpdate({ lines, depth });
      } catch {
        // A broken progress callback must never take down the engine worker.
      }
    };

    if (ctx.emitTimer) return;
    const wait = Math.max(0, 70 - (Date.now() - ctx.lastEmit));
    if (wait === 0) {
      emit();
    } else {
      ctx.emitTimer = setTimeout(emit, wait);
    }
  }

  _clearJobTimers(ctx) {
    if (ctx.watchdog) clearTimeout(ctx.watchdog);
    if (ctx.killTimer) clearTimeout(ctx.killTimer);
    if (ctx.emitTimer) clearTimeout(ctx.emitTimer);
    ctx.watchdog = null;
    ctx.killTimer = null;
    ctx.emitTimer = null;
  }

  _forceStop(ctx, error, graceMs = 1200) {
    if (ctx.done) return;
    if (!ctx.forceError) ctx.forceError = error;
    if (ctx.forceStopping) return;
    ctx.forceStopping = true;
    this._safeSend('stop');
    ctx.killTimer = setTimeout(() => {
      this._finish(ctx, ctx.forceError || error);
      this.kill();
    }, graceMs);
  }

  _finish(ctx, error, best = null) {
    if (ctx.done) return;
    ctx.done = true;
    this._clearJobTimers(ctx);
    if (ctx.job.signal && ctx.abortHandler) {
      ctx.job.signal.removeEventListener('abort', ctx.abortHandler);
    }
    if (this.current === ctx) this.current = null;

    if (error) {
      ctx.reject(error);
      return;
    }

    const lines = finalizeLines(sortedLines(ctx), best?.bestmove ?? null);
    const depth = lines.reduce((max, item) => Math.max(max, item.depth), 0);
    if (!best || (!best.bestmove && lines.length === 0)) {
      ctx.reject(new EngineError('Stockfish không trả về nước đi.', 'ENGINE_EMPTY'));
      return;
    }
    const bestmove = best.bestmove || lines[0]?.pvUci?.[0] || null;
    if (!bestmove && lines.length === 0) {
      ctx.reject(new EngineError('Stockfish không trả về nước đi.', 'ENGINE_EMPTY'));
      return;
    }
    ctx.resolve({ lines, bestmove, ponder: best.ponder || null, depth });
  }

  _handleExit(error) {
    if (this.exited) return;
    this.exited = true;
    this.alive = false;
    this.ready = false;
    this._rejectWaiters(error);
    if (this.current) {
      this._finish(this.current, error);
    }
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    if (this.proc) {
      try {
        this.proc.stdin.destroy();
      } catch {
        // ignore
      }
    }
  }

  kill() {
    const proc = this.proc;
    if (!this.exited) {
      this._handleExit(new EngineError('Stockfish đã dừng.', 'ENGINE_STOPPED'));
    }
    if (proc) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // already gone
      }
    }
  }

  /**
   * Run a single UCI search. Resolves with { lines, bestmove, ponder, depth }.
   */
  run(job) {
    if (!this.alive || !this.ready) {
      return Promise.reject(new EngineError('Stockfish chưa sẵn sàng.', 'ENGINE_NOT_READY'));
    }
    if (this.current) {
      return Promise.reject(new EngineError('Worker đang bận.', 'WORKER_BUSY'));
    }
    if (job.signal?.aborted) return Promise.reject(abortError());

    return new Promise((resolve, reject) => {
      const ctx = {
        job,
        resolve,
        reject,
        lines: new Map(),
        cancelRequested: false,
        forceStopping: false,
        forceError: null,
        done: false,
        lastEmit: 0,
        emitTimer: null,
        watchdog: null,
        killTimer: null,
        abortHandler: null,
      };
      this.current = ctx;

      const timeoutLimit = Number.isFinite(job.timeoutMs)
        ? job.timeoutMs
        : (job.movetimeMs || 1000) + this.timeoutExtraMs;
      ctx.watchdog = setTimeout(() => {
        this._forceStop(ctx, new EngineError('Stockfish phản hồi quá lâu.', 'ENGINE_TIMEOUT'), 1500);
      }, Math.max(500, timeoutLimit));

      if (job.signal) {
        ctx.abortHandler = () => {
          if (ctx.done || ctx.cancelRequested) return;
          ctx.cancelRequested = true;
          this._forceStop(ctx, abortError(), 1500);
        };
        job.signal.addEventListener('abort', ctx.abortHandler, { once: true });
      }

      try {
        this._send(`setoption name MultiPV value ${job.multipv}`);
        this._send(`setoption name Skill Level value ${job.skill}`);
        this._send(`position fen ${job.fen}`);
        let go = `go depth ${job.depth}`;
        if (job.movetimeMs) go += ` movetime ${job.movetimeMs}`;
        this._send(go);
      } catch (error) {
        this._finish(ctx, error);
      }
    });
  }
}

/**
 * A tiny fixed-size Stockfish pool. Browser requests wait in a bounded queue;
 * "play" and live "analyze" jobs are served before background game review.
 */
export class EnginePool {
  constructor({
    binary,
    workers = 2,
    threads = 2,
    hashMB = 384,
    maxQueue = 24,
    displayName = null,
    maxCacheEntries = 2000,
    timeoutExtraMs = 8000,
  }) {
    this.binary = binary;
    this.workerCount = workers;
    this.threads = threads;
    this.hashMB = hashMB;
    this.maxQueue = maxQueue;
    this.displayName = displayName;
    this.maxCacheEntries = maxCacheEntries;
    this.timeoutExtraMs = timeoutExtraMs;
    this.cache = new PositionCache({ maxEntries: maxCacheEntries });
    this.engineKey = '';
    this.slots = Array.from({ length: workers }, (_, id) => ({ id, worker: null, busy: false }));
    this.queue = [];
    this.seq = 0;
    this.closed = false;
    this.initialized = false;
    this.initError = null;
    this.draining = false;
  }

  async init() {
    if (this.initialized) return this;
    try {
      accessSync(this.binary, fsConstants.X_OK);
    } catch {
      const error = new EngineError(
        `Không tìm thấy Stockfish tại ${this.binary}. Chạy "npm run install:engine" để tải về.`,
        'ENGINE_NOT_INSTALLED',
      );
      this.initError = error;
      throw error;
    }

    this.slots = Array.from({ length: this.workerCount }, (_, id) => ({ id, worker: null, busy: false }));
    try {
      await Promise.all(this.slots.map((slot) => this._spawnWorker(slot)));
    } catch (error) {
      for (const slot of this.slots) {
        slot.worker?.kill();
        slot.worker = null;
      }
      this.initError = error instanceof EngineError ? error : new EngineError(`Không khởi động được Stockfish: ${error.message}`);
      throw this.initError;
    }

    this.closed = false;
    this.initialized = true;
    this.initError = null;
    const sample = this.slots.find((slot) => slot.worker?.name)?.worker;
    if (!this.displayName) {
      this.displayName = sample?.name || 'Stockfish';
    }
    // Engine identity/version + search topology form the cache namespace, so
    // results computed by an older binary or different limits are never reused.
    this.engineKey = [
      sample?.name || this.displayName,
      sample?.author || '',
      sample?.nnue || '',
      `t${this.threads}`,
      `h${this.hashMB}`,
      'wdl1',
    ].join('|');
    this.cache.clear();
    return this;
  }

  async _spawnWorker(slot) {
    const worker = new StockfishWorker({
      binary: this.binary,
      threads: this.threads,
      hashMB: this.hashMB,
      label: slot.id,
      timeoutExtraMs: this.timeoutExtraMs,
    });
    await worker.start();
    slot.worker = worker;
    return worker;
  }

  clearCache() {
    this.cache.clear();
  }

  _cacheKeyFor({ fen, depth, movetimeMs, multipv, skill }) {
    return PositionCache.key({
      engineKey: this.engineKey,
      fen,
      depth,
      movetimeMs,
      multipv,
      skill,
    });
  }

  /**
   * @param {{fen:string, depth:number, movetimeMs?:number, skill?:number, multipv?:number, priority?:number, signal?:AbortSignal, onUpdate?:Function}} options
   */
  submit(options) {
    if (this.closed) return Promise.reject(new EngineError('Engine đã đóng.', 'ENGINE_CLOSED'));
    if (!this.initialized) {
      return Promise.reject(this.initError || new EngineError('Stockfish chưa sẵn sàng.', 'ENGINE_NOT_READY'));
    }
    if (options.signal?.aborted) return Promise.reject(abortError());
    if (this.queue.length >= this.maxQueue) return Promise.reject(new EngineBusyError());

    const params = {
      fen: options.fen,
      depth: options.depth,
      movetimeMs: options.movetimeMs ?? 1000,
      skill: options.skill ?? 20,
      multipv: options.multipv ?? 1,
      timeoutMs: options.timeoutMs,
    };
    const cacheEnabled = options.cache !== false;
    const cacheKey = cacheEnabled ? this._cacheKeyFor(params) : null;
    if (cacheKey) {
      const cached = this.cache.get(cacheKey);
      if (cached) return Promise.resolve(cloneResult(cached));
    }

    return new Promise((resolve, reject) => {
      const job = {
        id: ++this.seq,
        ...params,
        priority: options.priority ?? 0,
        signal: options.signal,
        onUpdate: options.onUpdate,
        cacheKey,
        resolve,
        reject,
        state: 'queued',
        onQueuedAbort: null,
      };

      if (job.signal) {
        job.onQueuedAbort = () => {
          if (job.state !== 'queued') return;
          const index = this.queue.indexOf(job);
          if (index >= 0) this.queue.splice(index, 1);
          job.state = 'done';
          reject(abortError());
        };
        job.signal.addEventListener('abort', job.onQueuedAbort, { once: true });
      }

      this.queue.push(job);
      this._drain();
    });
  }

  _drain() {
    if (this.draining || this.closed) return;
    this.draining = true;
    try {
      while (true) {
        const slot = this.slots.find((item) => !item.busy);
        if (!slot || this.queue.length === 0) break;

        let bestIndex = 0;
        for (let i = 1; i < this.queue.length; i += 1) {
          if (this.queue[i].priority < this.queue[bestIndex].priority) bestIndex = i;
        }
        const [job] = this.queue.splice(bestIndex, 1);
        if (job.state !== 'queued') continue;

        if (job.signal && job.onQueuedAbort) {
          job.signal.removeEventListener('abort', job.onQueuedAbort);
          job.onQueuedAbort = null;
        }
        if (job.signal?.aborted) {
          job.state = 'done';
          job.reject(abortError());
          continue;
        }

        job.state = 'running';
        slot.busy = true;
        void this._runOnSlot(slot, job);
      }
    } finally {
      this.draining = false;
    }
  }

  async _runOnSlot(slot, job) {
    try {
      if (!slot.worker || !slot.worker.alive) {
        slot.worker = null;
        await this._spawnWorker(slot);
      }
      const result = await slot.worker.run(job);
      if (job.cacheKey) this.cache.set(job.cacheKey, cloneResult(result));
      job.state = 'done';
      job.resolve(result);
    } catch (error) {
      job.state = 'done';
      job.reject(error);
    } finally {
      slot.busy = false;
      if (!this.closed) this._drain();
    }
  }

  stats() {
    const busy = this.slots.filter((slot) => slot.busy).length;
    const sample = this.slots.find((slot) => slot.worker?.name)?.worker;
    return {
      available: this.initialized && !this.closed,
      name: sample?.name || this.displayName || 'Stockfish',
      author: sample?.author || null,
      nnue: sample?.nnue || null,
      workers: this.workerCount,
      threads: this.threads,
      hashMB: this.hashMB,
      busy,
      queued: this.queue.length,
      cache: this.cache.stats(),
      error: this.initError ? this.initError.message : null,
    };
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    const queued = this.queue.splice(0);
    for (const job of queued) {
      if (job.signal && job.onQueuedAbort) {
        job.signal.removeEventListener('abort', job.onQueuedAbort);
      }
      job.state = 'done';
      job.reject(abortError('Server đang dừng.'));
    }
    for (const slot of this.slots) {
      slot.worker?.kill();
      slot.worker = null;
      slot.busy = false;
    }
    this.initialized = false;
  }
}
