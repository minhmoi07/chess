#!/usr/bin/env node
/**
 * Builds the opening-position lookup used for the "Book" classification.
 *
 * Source: https://github.com/lichess-org/chess-openings (CC0-1.0).
 * Usage: node scripts/build-openings.mjs /path/to/chess-openings
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourceDir = process.argv[2];
if (!sourceDir) {
  console.error('Usage: node scripts/build-openings.mjs /path/to/lichess-org/chess-openings');
  process.exit(1);
}

const MAX_PLIES = 20;
const files = ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv'];
const positions = new Set();

for (const file of files) {
  const fullPath = path.join(sourceDir, file);
  const lines = fs.readFileSync(fullPath, 'utf8').trim().split('\n');
  for (let index = 1; index < lines.length; index += 1) {
    const columns = lines[index].split('\t');
    const pgn = columns[2];
    if (!pgn) continue;
    const game = new Chess();
    try {
      game.loadPgn(pgn);
    } catch {
      continue;
    }
    const history = game.history({ verbose: true });
    const replay = new Chess();
    for (let ply = 0; ply < history.length && ply < MAX_PLIES; ply += 1) {
      try {
        replay.move(history[ply].san);
      } catch {
        break;
      }
      positions.add(replay.fen().split(' ').slice(0, 4).join(' '));
    }
  }
}

const sorted = [...positions].sort();
const payload = {
  source: 'https://github.com/lichess-org/chess-openings',
  license: 'CC0-1.0',
  maxPly: MAX_PLIES,
  positions: sorted,
};
const target = path.join(rootDir, 'server', 'review', 'openings.json');
fs.writeFileSync(target, JSON.stringify(payload));
console.log(`Wrote ${sorted.length} opening positions to ${path.relative(rootDir, target)}`);
