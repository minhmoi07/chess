import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(__dirname, '..');

function clampInt(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function loadConfig(env = process.env) {
  const cpus = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  const workers = clampInt(env.ENGINE_WORKERS, 2, 1, 4);
  const defaultThreads = Math.max(1, Math.floor(cpus / workers));
  const threads = clampInt(env.ENGINE_THREADS, defaultThreads, 1, 16);
  const hashMB = clampInt(env.ENGINE_HASH_MB, 384, 16, 4096);
  const port = clampInt(env.PORT, 3000, 1, 65535);

  return {
    host: env.HOST || '127.0.0.1',
    port,
    isProduction: env.NODE_ENV === 'production',
    stockfishPath: env.STOCKFISH_PATH
      ? path.resolve(env.STOCKFISH_PATH)
      : path.join(ROOT_DIR, 'engine', 'stockfish'),
    engine: {
      workers,
      threads,
      hashMB,
      maxQueue: 24,
      maxCacheEntries: clampInt(env.ENGINE_CACHE_ENTRIES, 2000, 100, 20_000),
      timeoutExtraMs: clampInt(env.ENGINE_TIMEOUT_EXTRA_MS, 8000, 1000, 30_000),
    },
    limits: {
      maxReviewPlies: clampInt(env.MAX_REVIEW_PLIES, 200, 10, 400),
      maxPgnChars: 120_000,
      reviewMinDepth: 8,
      reviewMaxDepth: 18,
      reviewDefaultDepth: 14,
      liveMinDepth: 6,
      liveMaxDepth: 20,
      liveMaxMovetimeMs: 3000,
      maxMultipv: 3,
      maxConnections: clampInt(env.MAX_CONNECTIONS, 40, 2, 500),
      maxPendingPerSocket: 6,
    },
  };
}

/**
 * Six fixed playing strengths. The browser only sends a level number, so a
 * client can never ask the VPS engine for an expensive search by accident.
 */
export const PLAY_LEVELS = Object.freeze({
  1: { level: 1, label: 'Mới chơi', skill: 0, depth: 3, movetimeMs: 120 },
  2: { level: 2, label: 'Cơ bản', skill: 3, depth: 5, movetimeMs: 200 },
  3: { level: 3, label: 'Trung bình', skill: 6, depth: 7, movetimeMs: 300 },
  4: { level: 4, label: 'Khá', skill: 10, depth: 9, movetimeMs: 450 },
  5: { level: 5, label: 'Mạnh', skill: 14, depth: 12, movetimeMs: 650 },
  6: { level: 6, label: 'Rất mạnh', skill: 20, depth: 16, movetimeMs: 900 },
});

export function reviewMovetimeForDepth(depth) {
  // Movetime is a safety ceiling so a search still reaches the requested depth
  // on the 2-core/4-core VPS targets; Stockfish stops as soon as depth is hit.
  if (depth <= 10) return 700;
  if (depth <= 12) return 1100;
  if (depth <= 14) return 1700;
  if (depth <= 16) return 2800;
  if (depth <= 18) return 4500;
  return 6500;
}
