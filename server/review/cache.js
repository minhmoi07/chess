/**
 * Small bounded LRU cache for completed Stockfish position analyses.
 * Keys include FEN + search configuration + engine identity/version so stale
 * results can never leak across engine upgrades or settings changes.
 */
export class PositionCache {
  constructor({ maxEntries = 2000 } = {}) {
    this.maxEntries = Math.max(1, maxEntries);
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  static key({ engineKey, fen, depth, movetimeMs, multipv, skill }) {
    return JSON.stringify([engineKey || '', fen, depth ?? null, movetimeMs ?? null, multipv ?? 1, skill ?? 20]);
  }

  get(key) {
    if (!this.map.has(key)) {
      this.misses += 1;
      return null;
    }
    const value = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, value);
    this.hits += 1;
    return value;
  }

  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
  }

  clear() {
    this.map.clear();
    this.hits = 0;
    this.misses = 0;
  }

  get size() {
    return this.map.size;
  }

  stats() {
    return { size: this.map.size, maxEntries: this.maxEntries, hits: this.hits, misses: this.misses };
  }
}
