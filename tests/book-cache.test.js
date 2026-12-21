import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { bookInfo, bookPositionKey, isBookPosition } from '../server/review/book.js';
import { PositionCache } from '../server/review/cache.js';

describe('opening book (CC0 Lichess chess-openings)', () => {
  it('loads the bundled book with license metadata', () => {
    const info = bookInfo();
    expect(info.size).toBeGreaterThan(5000);
    expect(info.maxPly).toBe(20);
    expect(info.license).toBe('CC0-1.0');
    expect(info.source).toContain('chess-openings');
  });

  it('recognizes known opening positions and ignores clocks', () => {
    const game = new Chess();
    game.move('e4');
    game.move('e5');
    const fen = game.fen();
    expect(isBookPosition(fen, { ply: 2 })).toBe(true);
    expect(bookPositionKey(fen)).toBe(fen.split(/\s+/).slice(0, 4).join(' '));
    const otherClocks = fen.replace(/ 0 2$/, ' 7 42');
    expect(isBookPosition(otherClocks, { ply: 2 })).toBe(true);
  });

  it('rejects non-book positions, post-opening plies and malformed input', () => {
    // 3...Nh6 in the regression game is outside the named opening positions.
    const fen =
      'r1bqkb1r/pppp1ppp/2n4n/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    expect(isBookPosition(fen, { ply: 6 })).toBe(false);
    const startFen = new Chess().fen();
    expect(isBookPosition(startFen, { ply: 21 })).toBe(false);
    expect(isBookPosition('not-a-fen')).toBe(false);
    expect(isBookPosition(null)).toBe(false);
  });
});

describe('PositionCache', () => {
  const base = {
    engineKey: 'sf19|nnue|t2|h384',
    fen: 'start',
    depth: 12,
    movetimeMs: 1000,
    multipv: 3,
    skill: 20,
  };

  it('keeps keys distinct by engine, FEN and search config', () => {
    const keys = new Set([
      PositionCache.key(base),
      PositionCache.key({ ...base, engineKey: 'sf18' }),
      PositionCache.key({ ...base, fen: 'other' }),
      PositionCache.key({ ...base, depth: 14 }),
      PositionCache.key({ ...base, movetimeMs: 800 }),
      PositionCache.key({ ...base, multipv: 1 }),
      PositionCache.key({ ...base, skill: 10 }),
    ]);
    expect(keys.size).toBe(7);
  });

  it('behaves as a bounded LRU with hit/miss stats', () => {
    const cache = new PositionCache({ maxEntries: 2 });
    cache.set('a', { value: 1 });
    cache.set('b', { value: 2 });
    expect(cache.get('a')).toEqual({ value: 1 }); // refreshes a
    cache.set('c', { value: 3 }); // evicts b
    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeNull();
    expect(cache.get('a')).toEqual({ value: 1 });
    expect(cache.get('c')).toEqual({ value: 3 });
    expect(cache.stats()).toMatchObject({
      size: 2,
      maxEntries: 2,
      hits: 3,
      misses: 1,
    });
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.stats()).toMatchObject({ hits: 0, misses: 0 });
  });
});
