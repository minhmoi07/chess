import { describe, expect, it } from 'vitest';
import { materialLostByMove } from '../server/review/tactics.js';

// Move classification itself is delegated to WintrChess; tactics.js only
// provides the informational material-loss estimate shown on the coach card.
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

  it('handles malformed input safely', () => {
    expect(materialLostByMove({ fenBefore: null, uci: 'e2e4' })).toBe(0);
    expect(materialLostByMove({ fenBefore: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', uci: 'nonsense' })).toBe(0);
  });
});
