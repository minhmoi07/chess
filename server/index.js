import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { Chess } from 'chess.js';
import { PLAY_LEVELS, ROOT_DIR, loadConfig, reviewMovetimeForDepth } from './config.js';
import { EngineError, EnginePool } from './engine/pool.js';
import { pvToSan, reviewGame, uciToSan } from './review/review.js';
import { WINTR_CHESS_VERSION } from './review/wintrchess.js';

const APP_VERSION = '1.0.0';

class ClientInputError extends Error {
  constructor(message, code = 'BAD_REQUEST') {
    super(message);
    this.name = 'ClientInputError';
    this.code = code;
  }
}

function clampInt(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function describeError(error) {
  if (error instanceof ClientInputError) {
    return { code: error.code, message: error.message, internal: false };
  }
  if (error instanceof EngineError) {
    return { code: error.code, message: error.message, internal: false };
  }
  if (error?.name === 'ReviewInputError') {
    return { code: error.code || 'INVALID_PGN', message: error.message, internal: false };
  }
  return {
    code: 'INTERNAL_ERROR',
    message: 'Có lỗi xảy ra phía máy chủ. Vui lòng thử lại.',
    internal: true,
  };
}

function validatePosition(fen) {
  if (typeof fen !== 'string' || fen.length === 0 || fen.length > 120) {
    throw new ClientInputError('Thế cờ (FEN) không hợp lệ.', 'INVALID_FEN');
  }
  let game;
  try {
    game = new Chess(fen);
  } catch {
    throw new ClientInputError('Thế cờ (FEN) không hợp lệ.', 'INVALID_FEN');
  }
  if (game.isGameOver()) {
    throw new ClientInputError('Thế cờ đã kết thúc, không còn nước đi để phân tích.', 'GAME_OVER');
  }
  return game;
}

function wireLines(fen, lines) {
  return lines.map((line) => ({
    multipv: line.multipv,
    depth: line.depth,
    score: { type: line.score.type, value: line.score.value },
    ...(line.wdl ? { wdl: { win: line.wdl.win, draw: line.wdl.draw, loss: line.wdl.loss } } : {}),
    pvUci: line.pvUci.slice(0, 8),
    pvSan: pvToSan(fen, line.pvUci, 8),
  }));
}

export async function startServer() {
  const config = loadConfig();
  const pool = new EnginePool({
    binary: config.stockfishPath,
    workers: config.engine.workers,
    threads: config.engine.threads,
    hashMB: config.engine.hashMB,
    maxQueue: config.engine.maxQueue,
    maxCacheEntries: config.engine.maxCacheEntries,
    timeoutExtraMs: config.engine.timeoutExtraMs,
  });

  try {
    await pool.init();
    const stats = pool.stats();
    console.log(
      `[engine] ${stats.name}${stats.author ? ` · ${stats.author}` : ''} sẵn sàng · ${stats.workers} worker × ${stats.threads} thread · hash ${stats.hashMB} MB${stats.nnue ? ` · NNUE ${stats.nnue}` : ''}`,
    );
  } catch (error) {
    console.error(`[engine] ${error.message}`);
    console.error('[engine] Server vẫn chạy, nhưng các tính năng cờ sẽ báo lỗi cho tới khi Stockfish được cài.');
  }

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (config.isProduction) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https: http: ws: wss:; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      );
    }
    next();
  });

  app.get('/api/health', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const stats = pool.stats();
    res.json({
      ok: true,
      app: 'co-vua-hoc',
      version: APP_VERSION,
      engine: stats,
      classifier: {
        name: 'WintrChess',
        version: WINTR_CHESS_VERSION,
        module: 'wintrchess/classify',
        license: 'AGPL-3.0-only',
      },
      limits: {
        maxReviewPlies: config.limits.maxReviewPlies,
        reviewMinDepth: config.limits.reviewMinDepth,
        reviewMaxDepth: config.limits.reviewMaxDepth,
        reviewDefaultDepth: config.limits.reviewDefaultDepth,
        liveMaxMovetimeMs: config.limits.liveMaxMovetimeMs,
      },
      levels: Object.values(PLAY_LEVELS).map(({ level, label, depth, movetimeMs }) => ({
        level,
        label,
        depth,
        movetimeMs,
      })),
    });
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Không tìm thấy API.' });
  });

  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      }),
    );
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('*', (req, res) => {
      res
        .status(503)
        .type('text/plain; charset=utf-8')
        .send('Giao diện chưa được build. Chạy "npm run build" (hoặc "npm run dev" khi phát triển).');
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const clients = new Set();

  function send(client, payload) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify(payload));
    }
  }

  function sendError(client, id, error) {
    const info = describeError(error);
    if (info.internal) console.error('[ws] Lỗi không mong đợi:', error);
    send(client, { type: 'error', id: id ?? null, code: info.code, message: info.message });
  }

  /**
   * Register and run one cancellable browser request.
   * `work(signal, progress)` sends its own success messages via helpers.
   */
  function launchJob(client, id, kind, work) {
    if (typeof id !== 'string' || id.length === 0 || id.length > 80) {
      sendError(client, null, new ClientInputError('Thiếu mã yêu cầu.', 'BAD_REQUEST'));
      return;
    }
    const existing = client.jobs.get(id);
    if (existing) existing.controller.abort();
    if (client.jobs.size >= config.limits.maxPendingPerSocket) {
      sendError(client, id, new EngineError('Có quá nhiều yêu cầu cùng lúc, vui lòng thử lại.', 'TOO_MANY_REQUESTS'));
      return;
    }

    const controller = new AbortController();
    const entry = { controller, kind };
    client.jobs.set(id, entry);

    (async () => {
      try {
        await work(controller.signal, (payload) => send(client, payload));
      } catch (error) {
        if (error?.name === 'AbortError') return;
        if (client.ws.readyState === WebSocket.OPEN) sendError(client, id, error);
      } finally {
        if (client.jobs.get(id) === entry) client.jobs.delete(id);
      }
    })();
  }

  function handlePlay(client, msg, id) {
    launchJob(client, id, 'play', async (signal, progress) => {
      validatePosition(msg.fen);
      const levelNumber = Number(msg.level);
      const level = Number.isInteger(levelNumber) ? PLAY_LEVELS[levelNumber] : null;
      if (!level) throw new ClientInputError('Cấp độ chơi không hợp lệ.', 'INVALID_LEVEL');

      const result = await pool.submit({
        fen: msg.fen,
        depth: level.depth,
        movetimeMs: level.movetimeMs,
        skill: level.skill,
        multipv: 1,
        priority: 0,
        cache: false,
        signal,
      });
      if (!result.bestmove) throw new EngineError('Stockfish không tìm thấy nước đi.', 'ENGINE_EMPTY');

      progress({
        type: 'bestmove',
        id,
        fen: msg.fen,
        uci: result.bestmove,
        san: uciToSan(msg.fen, result.bestmove),
        score: result.lines[0]?.score || null,
        depth: result.depth,
      });
    });
  }

  function handleAnalyze(client, msg, id) {
    launchJob(client, id, 'analyze', async (signal, progress) => {
      validatePosition(msg.fen);
      const depth = clampInt(msg.depth, 18, config.limits.liveMinDepth, config.limits.liveMaxDepth);
      const multipv = clampInt(msg.multipv, 3, 1, config.limits.maxMultipv);
      const movetimeMs = clampInt(msg.movetimeMs, 1200, 80, config.limits.liveMaxMovetimeMs);

      const result = await pool.submit({
        fen: msg.fen,
        depth,
        movetimeMs,
        skill: 20,
        multipv,
        priority: 0,
        signal,
        onUpdate: ({ lines, depth: reachedDepth }) => {
          progress({
            type: 'analysis',
            id,
            fen: msg.fen,
            depth: reachedDepth,
            lines: wireLines(msg.fen, lines),
          });
        },
      });

      progress({
        type: 'analysisDone',
        id,
        fen: msg.fen,
        result: {
          bestmove: result.bestmove,
          depth: result.depth,
          lines: wireLines(msg.fen, result.lines),
        },
      });
    });
  }

  function handleReview(client, msg, id) {
    launchJob(client, id, 'review', async (signal, progress) => {
      const depth = clampInt(
        msg.depth,
        config.limits.reviewDefaultDepth,
        config.limits.reviewMinDepth,
        config.limits.reviewMaxDepth,
      );
      await reviewGame({
        pgn: msg.pgn,
        depth,
        movetimeMs: reviewMovetimeForDepth(depth),
        pool,
        maxPgnChars: config.limits.maxPgnChars,
        maxPlies: config.limits.maxReviewPlies,
        signal,
        onStart: (data) => progress({ type: 'reviewStart', id, ...data }),
        onMove: (move) => progress({ type: 'reviewMove', id, move }),
        onSummary: (summary) => progress({ type: 'reviewSummary', id, summary }),
      });
      progress({ type: 'reviewDone', id });
    });
  }

  function handleMessage(client, raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendError(client, null, new ClientInputError('Tin nhắn không hợp lệ.', 'BAD_REQUEST'));
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      sendError(client, null, new ClientInputError('Tin nhắn không hợp lệ.', 'BAD_REQUEST'));
      return;
    }

    const id = typeof msg.id === 'string' ? msg.id : null;

    switch (msg.type) {
      case 'ping':
        send(client, { type: 'pong', id });
        break;
      case 'play':
        handlePlay(client, msg, id);
        break;
      case 'analyze':
        handleAnalyze(client, msg, id);
        break;
      case 'review':
        handleReview(client, msg, id);
        break;
      case 'cancel': {
        if (id && client.jobs.has(id)) {
          client.jobs.get(id).controller.abort();
          client.jobs.delete(id);
        }
        break;
      }
      default:
        sendError(client, id, new ClientInputError('Loại yêu cầu không được hỗ trợ.', 'UNKNOWN_TYPE'));
    }
  }

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    if (clients.size >= config.limits.maxConnections) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws) => {
    const client = { ws, jobs: new Map(), alive: true };
    clients.add(client);

    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('message', (data) => handleMessage(client, data));
    ws.on('error', () => {
      // 'close' cleans up the jobs below.
    });
    ws.on('close', () => {
      clients.delete(client);
      for (const job of client.jobs.values()) job.controller.abort();
      client.jobs.clear();
    });

    send(client, { type: 'ready', version: APP_VERSION, engine: pool.stats() });
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.ws.terminate();
        continue;
      }
      client.alive = false;
      try {
        client.ws.ping();
      } catch {
        client.ws.terminate();
      }
    }
  }, 25_000);
  heartbeat.unref?.();

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`[server] Cổng ${config.port} đang được dùng. Đặt PORT khác rồi chạy lại.`);
    } else {
      console.error('[server] Lỗi máy chủ:', error);
    }
    process.exit(1);
  });

  await new Promise((resolve) => server.listen(config.port, config.host, resolve));
  console.log(`[server] Đang chạy tại http://${config.host}:${config.port}`);

  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[server] Nhận ${signal}, đang dừng...`);
    clearInterval(heartbeat);
    for (const client of clients) {
      for (const job of client.jobs.values()) job.controller.abort();
      try {
        client.ws.terminate();
      } catch {
        // ignore
      }
    }
    clients.clear();
    wss.close();
    pool.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2500).unref();
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return { server, pool, app };
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  startServer().catch((error) => {
    console.error('[server] Không thể khởi động:', error);
    process.exit(1);
  });
}
