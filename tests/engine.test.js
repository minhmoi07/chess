import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { EnginePool } from '../server/engine/pool.js';
import { buildMoveReview, parsePgn, pvToSan, reviewGame } from '../server/review/review.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BINARY = path.join(ROOT, 'engine', 'stockfish');
const hasEngine = existsSync(BINARY);
const START_FEN = new Chess().fen();
const REGRESSION_PGN = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nh6 4. d3 Be7 5. Bxh6 gxh6 *';

const cp = (value) => ({ type: 'cp', value });
const mate = (value) => ({ type: 'mate', value });

function isNegativeScore(score) {
  if (score.type === 'mate') {
    return score.value < 0 || (score.value === 0 && false);
  }
  return score.value < 0;
}

describe.skipIf(!hasEngine)('Stockfish 19 integration', () => {
  let pool;

  beforeAll(async () => {
    pool = new EnginePool({
      binary: BINARY,
      workers: 2,
      threads: 1,
      hashMB: 64,
      maxQueue: 12,
      maxCacheEntries: 100,
      timeoutExtraMs: 6000,
    });
    await pool.init();
  }, 30_000);

  afterAll(() => {
    pool?.close();
  });

  it('reports real UCI metadata, NNUE, threads/hash and cache stats', () => {
    const stats = pool.stats();
    expect(stats.available).toBe(true);
    expect(stats.name).toMatch(/Stockfish 19/i);
    expect(stats.author).toMatch(/Stockfish/i);
    expect(stats.nnue).toMatch(/\.nnue$/i);
    expect(stats.workers).toBe(2);
    expect(stats.threads).toBe(1);
    expect(stats.hashMB).toBe(64);
    expect(stats.cache).toMatchObject({ maxEntries: 100 });
    expect(stats.error).toBeNull();
  });

  it('returns MultiPV lines, a legal bestmove and parses completed search data', async () => {
    const result = await pool.submit({
      fen: START_FEN,
      depth: 8,
      movetimeMs: 800,
      skill: 20,
      multipv: 3,
      priority: 1,
    });
    expect(result.bestmove).toMatch(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
    expect(result.lines.length).toBeGreaterThanOrEqual(2);
    expect(result.lines.length).toBeLessThanOrEqual(3);
    expect(result.depth).toBeGreaterThanOrEqual(6);
    expect(result.lines.map((line) => line.multipv)).toEqual(
      [...result.lines.map((line) => line.multipv)].sort((a, b) => a - b),
    );
    for (const line of result.lines) {
      expect(line.depth).toBeGreaterThan(0);
      expect(['cp', 'mate']).toContain(line.score.type);
      expect(line.wdl).toBeTruthy();
      expect(line.wdl.win + line.wdl.draw + line.wdl.loss).toBeGreaterThan(0);
      expect(line.pvUci.length).toBeGreaterThan(0);
      // Every PV move must be legal from the analysed position.
      const chess = new Chess(START_FEN);
      for (const uci of line.pvUci) {
        chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length > 4 ? uci[4] : undefined,
        });
      }
    }
    expect(result.lines[0].pvUci[0]).toBe(result.bestmove);
  }, 20_000);

  it('scores positions from the side-to-move point of view (no sign inversion)', async () => {
    const whiteQueensideMissing = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1';
    const blackQueenMissing = 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1';
    const [whiteToMove, blackToMove] = await Promise.all([
      pool.submit({ fen: whiteQueensideMissing, depth: 6, movetimeMs: 400, skill: 20, multipv: 1 }),
      pool.submit({ fen: blackQueenMissing, depth: 6, movetimeMs: 400, skill: 20, multipv: 1 }),
    ]);
    // In both positions the side to move is down a queen, so the side-to-move
    // score must be strongly negative. A White-POV bug would flip the second.
    expect(isNegativeScore(whiteToMove.lines[0].score)).toBe(true);
    expect(isNegativeScore(blackToMove.lines[0].score)).toBe(true);
  }, 20_000);

  it('caches completed analyses by engine/FEN/config and returns defensive clones', async () => {
    pool.clearCache();
    const query = {
      fen: START_FEN,
      depth: 4,
      movetimeMs: 250,
      skill: 20,
      multipv: 1,
      priority: 5,
    };
    const first = await pool.submit(query);
    const afterFirst = pool.stats().cache;
    expect(afterFirst.misses).toBe(1);
    expect(afterFirst.hits).toBe(0);
    expect(afterFirst.size).toBe(1);

    // Mutating the returned object must not corrupt the cached copy.
    first.lines[0].pvUci.push('tampered');

    const second = await pool.submit({ ...query, priority: 5 });
    const afterSecond = pool.stats().cache;
    expect(afterSecond.hits).toBe(1);
    expect(afterSecond.misses).toBe(1);
    expect(second.lines[0].pvUci).not.toContain('tampered');

    // Different search configuration is a distinct cache key.
    await pool.submit({ ...query, depth: 5 });
    expect(pool.stats().cache.misses).toBe(2);
    expect(pool.stats().cache.size).toBe(2);
  }, 20_000);

  it('aborts an active search promptly and keeps the worker usable', async () => {
    const controller = new AbortController();
    const pending = pool.submit({
      fen: START_FEN,
      depth: 30,
      movetimeMs: 5000,
      skill: 20,
      multipv: 3,
      priority: 1,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 60);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

    const next = await pool.submit({
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      depth: 4,
      movetimeMs: 250,
      skill: 20,
      multipv: 1,
      priority: 5,
    });
    expect(next.lines.length).toBeGreaterThan(0);
    expect(pool.stats().available).toBe(true);
  }, 20_000);

  it('times out a stuck search gracefully and recovers', async () => {
    await expect(
      pool.submit({
        fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        depth: 30,
        movetimeMs: 5000,
        timeoutMs: 150,
        skill: 20,
        multipv: 1,
        priority: 1,
      }),
    ).rejects.toMatchObject({ code: 'ENGINE_TIMEOUT' });

    const next = await pool.submit({
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      depth: 5,
      movetimeMs: 300,
      skill: 20,
      multipv: 1,
      priority: 5,
    });
    expect(next.lines.length).toBeGreaterThan(0);
    expect(pool.stats().available).toBe(true);
  }, 20_000);

  it('regression: 4...Be7 is WintrChess Best/Excellent (near-best) with consistent White POV', async () => {
    const { reviewedMoves, summary } = await reviewGame({
      pgn: REGRESSION_PGN,
      depth: 12,
      movetimeMs: 600,
      pool,
    });

    expect(reviewedMoves).toHaveLength(10);
    const be7 = reviewedMoves[7]; // ply 8: 4...Be7
    expect(be7.san).toBe('Be7');
    expect(be7.color).toBe('b');
    // Stockfish 19 at this depth prefers 4...d6; the site now reports that
    // honestly instead of pretending Be7 is the top move.
    expect(be7.isBest).toBe(false);
    expect(be7.bestSan).toBe('d6');
    // WintrChess's Best bucket includes moves losing < 1% Win% even when
    // Stockfish's top PV is another move; 4...Be7 sits near that boundary
    // (Best at some depths, Excellent at others) depending on search noise.
    expect(['best', 'excellent']).toContain(be7.classificationRaw);
    expect(be7.classification).toBe(be7.classificationRaw);
    expect(be7.epLoss).toBeGreaterThanOrEqual(0);
    expect(be7.epLoss).toBeLessThanOrEqual(0.02);
    // Both evaluations show White slightly better (from Black's POV they are
    // negative). This guards against the historical white/black inversion.
    expect(be7.evalBefore.type).toBe('cp');
    expect(be7.evalAfter.type).toBe('cp');
    expect(be7.evalBefore.value).toBeLessThan(0);
    expect(be7.evalAfter.value).toBeLessThan(0);
    expect(be7.evalWhiteBefore.value).toBeGreaterThan(0);
    expect(be7.evalWhiteAfter.value).toBeGreaterThan(0);
    expect(be7.evalWhiteBefore.value).toBe(-be7.evalBefore.value);
    expect(be7.evalWhiteAfter.value).toBe(-be7.evalAfter.value);

    // 5.Bxh6 is an equal bishop-for-knight exchange after gxh6, so it must
    // not be dressed up as a Brilliant sacrifice.
    const bxh6 = reviewedMoves[8];
    expect(bxh6.san).toBe('Bxh6');
    expect(bxh6.classification).toBe('best');
    expect(bxh6.isSacrifice).toBe(false);
    expect(reviewedMoves.some((move) => move.classification === 'brilliant')).toBe(false);

    expect(summary.totalPlies).toBe(10);
    expect(summary.accuracy.white).toBeGreaterThanOrEqual(0);
    expect(summary.accuracy.white).toBeLessThanOrEqual(100);
    expect(summary.accuracy.black).toBeGreaterThanOrEqual(0);
    expect(summary.accuracy.black).toBeLessThanOrEqual(100);
    expect(summary.counts.white.blunder).toBe(0);
    expect(summary.counts.black.blunder).toBe(0);
    const totalCounted = Object.values(summary.counts.white).reduce((a, b) => a + b, 0) +
      Object.values(summary.counts.black).reduce((a, b) => a + b, 0);
    expect(totalCounted).toBe(10);
    expect(summary.keyMomentPly).toBeGreaterThanOrEqual(1);
    expect(summary.keyMomentPly).toBeLessThanOrEqual(10);
  }, 60_000);

  it('documented WintrChess-lib difference: Opera 16.Qb8+ is Best (forced-mate sacrifice rejected by isMoveImportant)', async () => {
    const pgn =
      '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 ' +
      '8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 ' +
      '14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#';
    const parsed = parsePgn(pgn);
    const move = parsed.moves[30]; // 31st ply: 16.Qb8+
    expect(move.san).toBe('Qb8+');

    const analyze = async (fen) => {
      const result = await pool.submit({
        fen,
        depth: 16,
        movetimeMs: 1200,
        skill: 20,
        multipv: 3,
        priority: 1,
      });
      return {
        terminal: null,
        winner: null,
        lines: result.lines.map((line) => ({
          multipv: line.multipv,
          depth: line.depth,
          score: line.score,
          pvUci: line.pvUci,
          pvSan: pvToSan(fen, line.pvUci, 8),
        })),
      };
    };

    const before = await analyze(move.beforeFen);
    const after = await analyze(move.afterFen);
    const reviewed = buildMoveReview(move, before, after, {
      previousMove: parsed.moves[29],
      previousFen: parsed.moves[29].beforeFen,
      lastWinPercentLoss: 0.02,
    });

    expect(reviewed.isBest).toBe(true);
    expect(reviewed.bestSan).toBe('Qb8+');
    expect(reviewed.evalAfter.type).toBe('mate');
    expect(reviewed.evalAfter.value).toBeGreaterThan(0);
    expect(reviewed.evalWhiteAfter).toEqual(reviewed.evalAfter);
    // wintrchess@1.2.12 isMoveImportant() rejects a move whose resulting
    // position is already >= 93% winning (including any forced mate), while
    // the older WintrChess website checked the second-best line instead.
    expect(reviewed.classificationRaw).toBe('best');
    expect(reviewed.classification).toBe('best');
    expect(reviewed.isSacrifice).toBe(false);
  }, 30_000);

  it('real Brilliant: Legall mate 5.Nxe5 queen sacrifice is recognized by WintrChess', async () => {
    const { reviewedMoves } = await reviewGame({
      pgn: '1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5#',
      depth: 12,
      movetimeMs: 800,
      pool,
    });
    const nxe5 = reviewedMoves[8]; // ply 9
    expect(nxe5.san).toBe('Nxe5');
    expect(nxe5.classificationRaw).toBe('brilliant');
    expect(nxe5.classification).toBe('brilliant');
    expect(nxe5.isSacrifice).toBe(true);
    expect(nxe5.classificationEngine).toBe('WintrChess 1.2.12');
  }, 60_000);

  it('ordinary tactical miniature: checkmate is Best and no Brilliant is invented', async () => {
    const { reviewedMoves, summary } = await reviewGame({
      pgn: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#',
      depth: 10,
      movetimeMs: 500,
      pool,
    });
    expect(reviewedMoves).toHaveLength(7);
    expect(reviewedMoves[6]).toMatchObject({
      san: 'Qxf7#',
      classification: 'best',
      isSacrifice: false,
      terminalAfter: 'checkmate',
    });
    expect(reviewedMoves.some((move) => move.classification === 'brilliant')).toBe(false);
    expect(summary.accuracy.white).toBeGreaterThanOrEqual(0);
    expect(summary.accuracy.white).toBeLessThanOrEqual(100);
    expect(summary.counts.white.brilliant).toBe(0);
    expect(summary.counts.black.brilliant).toBe(0);
  }, 60_000);

  it('real tactical blunder: leaving a queen en prise loses material', async () => {
    const fen = 'r7/p3kp2/5n2/7Q/8/8/P4P2/R3K3 w - - 0 1';
    const parsed = parsePgn(`[SetUp "1"]\n[FEN "${fen}"]\n\n1. a3 *`);
    const move = parsed.moves[0];
    expect(move.san).toBe('a3');

    const analyze = async (targetFen) => {
      const result = await pool.submit({
        fen: targetFen,
        depth: 10,
        movetimeMs: 600,
        skill: 20,
        multipv: 3,
        priority: 1,
      });
      return {
        terminal: null,
        winner: null,
        lines: result.lines.map((line) => ({
          multipv: line.multipv,
          depth: line.depth,
          score: line.score,
          pvUci: line.pvUci,
          pvSan: pvToSan(targetFen, line.pvUci, 8),
        })),
      };
    };

    const before = await analyze(move.beforeFen);
    const after = await analyze(move.afterFen);
    const reviewed = buildMoveReview(move, before, after);
    expect(reviewed.isBest).toBe(false);
    expect(reviewed.classification).toBe('blunder');
    expect(reviewed.epLoss).toBeGreaterThan(0.2);
    expect(reviewed.materialLost).toBeGreaterThanOrEqual(9);
    // White is the mover, so White's POV equals the mover POV here.
    expect(reviewed.evalWhiteBefore).toEqual(reviewed.evalBefore);
    expect(reviewed.evalWhiteAfter).toEqual(reviewed.evalAfter);
    expect(reviewed.evalWhiteBefore.value).toBeGreaterThan(0);
    expect(reviewed.evalWhiteAfter.value).toBeLessThan(0);
  }, 30_000);
});
