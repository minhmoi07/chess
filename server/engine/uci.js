/**
 * Small, dependency-free helpers for reading Stockfish's UCI output.
 */

function toInt(token) {
  if (token === undefined) return null;
  const value = Number.parseInt(token, 10);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parse one `info ...` line. Returns null for non-info lines and for
 * `info string ...` diagnostics so callers never mistake a log line for a score.
 */
export function parseInfoLine(line) {
  if (typeof line !== 'string' || !line.startsWith('info ')) return null;
  if (line.startsWith('info string')) return null;

  const tokens = line.trim().split(/\s+/);
  const info = {
    depth: null,
    seldepth: null,
    multipv: 1,
    score: null,
    wdl: null,
    nodes: null,
    nps: null,
    hashfull: null,
    time: null,
    pv: [],
  };

  let i = 1;
  while (i < tokens.length) {
    const token = tokens[i];
    switch (token) {
      case 'pv':
        info.pv = tokens.slice(i + 1);
        i = tokens.length;
        break;
      case 'depth':
        info.depth = toInt(tokens[i + 1]);
        i += 2;
        break;
      case 'seldepth':
        info.seldepth = toInt(tokens[i + 1]);
        i += 2;
        break;
      case 'multipv': {
        const value = toInt(tokens[i + 1]);
        info.multipv = value && value > 0 ? value : 1;
        i += 2;
        break;
      }
      case 'score': {
        const type = tokens[i + 1];
        const value = toInt(tokens[i + 2]);
        if ((type === 'cp' || type === 'mate') && value !== null) {
          const score = { type, value };
          i += 3;
          const bound = tokens[i];
          if (bound === 'lowerbound' || bound === 'upperbound') {
            score.bound = bound;
            i += 1;
          }
          info.score = score;
        } else {
          i += 1;
        }
        break;
      }
      case 'wdl': {
        const win = toInt(tokens[i + 1]);
        const draw = toInt(tokens[i + 2]);
        const loss = toInt(tokens[i + 3]);
        if (win !== null && draw !== null && loss !== null && win >= 0 && draw >= 0 && loss >= 0) {
          const total = win + draw + loss;
          if (total > 0) info.wdl = { win, draw, loss };
        }
        i += 4;
        break;
      }
      case 'nodes':
        info.nodes = toInt(tokens[i + 1]);
        i += 2;
        break;
      case 'nps':
        info.nps = toInt(tokens[i + 1]);
        i += 2;
        break;
      case 'hashfull':
        info.hashfull = toInt(tokens[i + 1]);
        i += 2;
        break;
      case 'time':
        info.time = toInt(tokens[i + 1]);
        i += 2;
        break;
      default:
        // Unknown UCI fields (wdl, tbhits, currmove, ...) are irrelevant here.
        i += 1;
        break;
    }
  }

  return info;
}

/**
 * Convert a parsed UCI info line into the wire format used by the app.
 * Bound scores and lines without a usable move are skipped.
 */
export function toEngineLine(info) {
  if (!info || !info.score || info.score.bound) return null;
  if (!Array.isArray(info.pv) || info.pv.length === 0) return null;
  if (info.pv[0] === '(none)' || info.pv[0] === '0000') return null;

  return {
    multipv: info.multipv || 1,
    depth: info.depth ?? 0,
    score: { type: info.score.type, value: info.score.value },
    ...(info.wdl ? { wdl: { win: info.wdl.win, draw: info.wdl.draw, loss: info.wdl.loss } } : {}),
    pvUci: info.pv.filter((move) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)),
    pvSan: [],
    nodes: info.nodes ?? null,
    nps: info.nps ?? null,
  };
}

export function parseUciOptionLine(line) {
  if (typeof line !== 'string' || !line.startsWith('option name ')) return null;
  const match = /^option name (.+?) type (\S+)(?: default (.*?))?(?: min (-?\d+))?(?: max (-?\d+))?$/.exec(
    line.trim(),
  );
  if (!match) return null;
  const [, name, type, rawDefault, rawMin, rawMax] = match;
  const value = rawDefault === undefined ? null : rawDefault === '<empty>' ? '' : rawDefault;
  return {
    name,
    type,
    default: value,
    min: rawMin === undefined ? null : Number(rawMin),
    max: rawMax === undefined ? null : Number(rawMax),
  };
}

export function parseBestmove(line) {
  if (typeof line !== 'string' || !line.startsWith('bestmove')) return null;
  const parts = line.trim().split(/\s+/);
  const move = parts[1];
  const ponder = parts[2] === 'ponder' ? parts[3] : null;
  return {
    bestmove: !move || move === '(none)' || move === '0000' ? null : move,
    ponder: ponder || null,
  };
}
