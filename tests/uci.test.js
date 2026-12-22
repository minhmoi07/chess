import { describe, expect, it } from 'vitest';
import {
  parseBestmove,
  parseInfoLine,
  parseUciOptionLine,
  toEngineLine,
} from '../server/engine/uci.js';

describe('parseInfoLine', () => {
  it('parses depth, multipv, cp score and pv', () => {
    const info = parseInfoLine(
      'info depth 14 seldepth 20 multipv 2 score cp -35 nodes 12345 nps 90000 hashfull 12 time 410 pv e7e5 g1f3 b8c6 f1b5',
    );
    expect(info).toMatchObject({
      depth: 14,
      seldepth: 20,
      multipv: 2,
      score: { type: 'cp', value: -35 },
      nodes: 12345,
      nps: 90000,
      hashfull: 12,
      time: 410,
      pv: ['e7e5', 'g1f3', 'b8c6', 'f1b5'],
    });
  });

  it('parses mate scores and WDL triples', () => {
    const info = parseInfoLine('info depth 9 multipv 1 score mate 3 wdl 1000 0 0 pv d8h4 g2g3 d8d1');
    expect(info.score).toEqual({ type: 'mate', value: 3 });
    expect(info.wdl).toEqual({ win: 1000, draw: 0, loss: 0 });
    expect(info.pv).toEqual(['d8h4', 'g2g3', 'd8d1']);
  });

  it('ignores malformed WDL triples and keeps cp lines intact', () => {
    const info = parseInfoLine('info depth 8 score cp 35 wdl 450 400 150 nodes 99 pv e2e4 e7e5');
    expect(info.score).toEqual({ type: 'cp', value: 35 });
    expect(info.wdl).toEqual({ win: 450, draw: 400, loss: 150 });
    expect(parseInfoLine('info depth 2 score cp 5 wdl x 1 2 pv e2e4').wdl).toBeNull();
    expect(parseInfoLine('info depth 2 score cp 5 wdl 0 0 0 pv e2e4').wdl).toBeNull();
  });

  it('keeps bound markers so they can be filtered out', () => {
    const info = parseInfoLine('info depth 5 score cp 40 lowerbound pv e2e4');
    expect(info.score).toEqual({ type: 'cp', value: 40, bound: 'lowerbound' });
  });

  it('returns null for non-info and info string lines', () => {
    expect(parseInfoLine('bestmove e2e4')).toBeNull();
    expect(parseInfoLine('info string NNUE evaluation using nn.nnue')).toBeNull();
    expect(parseInfoLine(null)).toBeNull();
  });

  it('defaults multipv to 1', () => {
    const info = parseInfoLine('info depth 3 score cp 12 pv e2e4');
    expect(info.multipv).toBe(1);
  });
});

describe('toEngineLine', () => {
  it('converts a complete info object', () => {
    const line = toEngineLine(
      parseInfoLine('info depth 12 multipv 2 score cp 25 wdl 500 400 100 pv e2e4 e7e5'),
    );
    expect(line).toMatchObject({
      multipv: 2,
      depth: 12,
      score: { type: 'cp', value: 25 },
      wdl: { win: 500, draw: 400, loss: 100 },
      pvUci: ['e2e4', 'e7e5'],
      pvSan: [],
    });
  });

  it('skips bound scores, missing scores and empty pv', () => {
    expect(toEngineLine(parseInfoLine('info depth 5 score cp 40 lowerbound pv e2e4'))).toBeNull();
    expect(toEngineLine(parseInfoLine('info depth 5 pv e2e4'))).toBeNull();
    expect(toEngineLine(parseInfoLine('info depth 5 score cp 10 pv'))).toBeNull();
    expect(toEngineLine(parseInfoLine('info depth 5 score cp 10 pv (none)'))).toBeNull();
  });

  it('drops invalid UCI tokens from the pv', () => {
    const line = toEngineLine(parseInfoLine('info depth 4 score cp 5 pv e2e4 nonsense e7e5'));
    expect(line.pvUci).toEqual(['e2e4', 'e7e5']);
  });
});

describe('parseBestmove', () => {
  it('parses bestmove with ponder', () => {
    expect(parseBestmove('bestmove e2e4 ponder e7e5')).toEqual({ bestmove: 'e2e4', ponder: 'e7e5' });
  });

  it('maps (none) to null', () => {
    expect(parseBestmove('bestmove (none)')).toEqual({ bestmove: null, ponder: null });
    expect(parseBestmove('bestmove 0000')).toEqual({ bestmove: null, ponder: null });
  });

  it('returns null for other lines', () => {
    expect(parseBestmove('info depth 1')).toBeNull();
    expect(parseBestmove(undefined)).toBeNull();
  });
});

describe('parseUciOptionLine', () => {
  it('parses numeric and string options with defaults and bounds', () => {
    expect(parseUciOptionLine('option name Threads type spin default 1 min 1 max 1024')).toEqual({
      name: 'Threads',
      type: 'spin',
      default: '1',
      min: 1,
      max: 1024,
    });
    expect(parseUciOptionLine('option name EvalFile type string default nn-1a298aa575a0.nnue')).toEqual({
      name: 'EvalFile',
      type: 'string',
      default: 'nn-1a298aa575a0.nnue',
      min: null,
      max: null,
    });
    expect(parseUciOptionLine('option name UCI_ShowWDL type check default false')).toEqual({
      name: 'UCI_ShowWDL',
      type: 'check',
      default: 'false',
      min: null,
      max: null,
    });
  });

  it('ignores unrelated lines', () => {
    expect(parseUciOptionLine('id name Stockfish 19')).toBeNull();
    expect(parseUciOptionLine('')).toBeNull();
  });
});
