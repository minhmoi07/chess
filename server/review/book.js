import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OPENINGS_PATH = path.join(__dirname, 'openings.json');

let cache = null;

function loadBook() {
  if (cache) return cache;
  const raw = fs.readFileSync(OPENINGS_PATH, 'utf8');
  const payload = JSON.parse(raw);
  cache = {
    positions: new Set(payload.positions || []),
    maxPly: Number(payload.maxPly) || 20,
    source: payload.source || '',
    license: payload.license || '',
  };
  return cache;
}

/** FEN position identity ignoring clocks (board, turn, castling, en passant). */
export function bookPositionKey(fen) {
  if (typeof fen !== 'string') return '';
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

/**
 * True when `fen` is a named opening position from the bundled CC0
 * lichess-org/chess-openings dataset, restricted to the opening phase.
 */
export function isBookPosition(fen, { ply = null } = {}) {
  if (typeof fen !== 'string' || !fen) return false;
  const book = loadBook();
  if (ply !== null && ply !== undefined && ply > book.maxPly) return false;
  return book.positions.has(bookPositionKey(fen));
}

export function bookInfo() {
  const book = loadBook();
  return { size: book.positions.size, maxPly: book.maxPly, source: book.source, license: book.license };
}
