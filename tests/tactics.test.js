import { describe, expect, it } from 'vitest';
import { analyzeMoveTactics, materialLostByMove } from '../server/review/tactics.js';

describe('analyzeMoveTactics', () => {
  it('detects a free capture and flags capturedFreeMaterial', () => {
    // White king can capture an undefended black queen on d1.
    const fen = '4k3/8/8/8/8/8/8/3qK2R w K - 0 1';
    const result = analyzeMoveTactics(fen, 'e1d1');
    expect(result.legal).toBe(true);
    expect(result.captured).toBe('q');
    expect(result.capturedFreeMaterial).toBe(true);
    expect(result.isSacrifice).toBe(false);
    expect(result.netSacrifice).toBe(0);
    expect(result.capturedValue).toBe(9);
  });

  it('rejects an equal exchange as a sacrifice', () => {
    // Bxf6 gxf6: bishop (3) for knight (3) with a pawn recapture.
    const fen = '4k3/6p1/5n2/6B1/8/8/8/4K3 w - - 0 1';
    const result = analyzeMoveTactics(fen, 'g5f6');
    expect(result.legal).toBe(true);
    expect(result.captured).toBe('n');
    expect(result.isSacrifice).toBe(false);
    expect(result.netSacrifice).toBe(0);
  });

  it('accepts a genuine piece sacrifice (Bxh7+ Kxh7)', () => {
    const fen = '6k1/7p/8/8/8/3B4/8/4K3 w - - 0 1';
    const result = analyzeMoveTactics(fen, 'd3h7');
    expect(result.legal).toBe(true);
    expect(result.captured).toBe('p');
    expect(result.givesCheck).toBe(true);
    expect(result.isSacrifice).toBe(true);
    expect(result.netSacrifice).toBe(2);
    expect(result.capturedValue).toBe(1);
    expect(result.opponentGain).toBe(3);
    expect(result.sacrificedSquares).toEqual(['h7']);
  });

  it('detects checkmate, check evasion and promotions', () => {
    // Position after 1. f3 e5 2. g4: Qh4# is checkmate.
    const mateFen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2';
    const mate = analyzeMoveTactics(mateFen, 'd8h4');
    expect(mate.isCheckmate).toBe(true);
    expect(mate.givesCheck).toBe(true);
    expect(mate.wasInCheck).toBe(false);

    const checkFen = '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1';
    const evade = analyzeMoveTactics(checkFen, 'e1e2');
    expect(evade.legal).toBe(true);
    expect(evade.wasInCheck).toBe(true);
    expect(evade.capturedFreeMaterial).toBe(true);

    const promoFen = '8/P7/8/8/8/8/8/4K2k w - - 0 1';
    const promo = analyzeMoveTactics(promoFen, 'a7a8q');
    expect(promo.legal).toBe(true);
    expect(promo.promotion).toBe('q');
  });

  it('returns NO_TACTICS for illegal or malformed moves', () => {
    const fen = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';
    expect(analyzeMoveTactics(fen, 'e1e8').legal).toBe(false);
    expect(analyzeMoveTactics(fen, 'nonsense').legal).toBe(false);
    expect(analyzeMoveTactics(null, 'e1e2').legal).toBe(false);
  });
});

describe('materialLostByMove', () => {
  it('measures material lost by hanging a knight compared with the best line', () => {
    // White knight on d4 is attacked by the e5 pawn; Ke2?? loses it to exd4,
    // while Nf3 saves it.
    const fen = '4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1';
    const lost = materialLostByMove({
      fenBefore: fen,
      uci: 'e1e2',
      pvAfter: ['e5d4'],
      bestPv: ['d4f3'],
    });
    expect(lost).toBe(3);
  });

  it('returns 0 when the played move follows the best material outcome', () => {
    const fen = '4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1';
    expect(
      materialLostByMove({
        fenBefore: fen,
        uci: 'd4f3',
        pvAfter: ['e8d8'],
        bestPv: ['d4f3'],
      }),
    ).toBe(0);
  });

  it('counts a missed recapture using the material before the opponent move', () => {
    // Before White's previous move Black had knight d6 + pawn c7 vs pawn e5.
    // White played exd6 (capturing the knight); Black should recapture cxd6.
    const fenPrevious = '4k3/2p5/3n4/4P3/8/8/8/4K3 w - - 0 1';
    const fenBefore = '4k3/2p5/3P4/8/8/8/8/4K3 b - - 0 1';
    const bestPv = ['c7d6'];
    const missed = materialLostByMove({
      fenBefore,
      uci: 'e8f8',
      pvAfter: ['e1f2'],
      bestPv,
      fenPrevious,
    });
    expect(missed).toBe(1);
    const recaptured = materialLostByMove({
      fenBefore,
      uci: 'c7d6',
      pvAfter: ['e1f2'],
      bestPv,
      fenPrevious,
    });
    expect(recaptured).toBe(0);
  });
});
