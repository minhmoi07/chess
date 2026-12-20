export type Color = 'w' | 'b';
export type Orientation = 'white' | 'black';
export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export type Classification =
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface EngineScore {
  type: 'cp' | 'mate';
  value: number;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  score: EngineScore;
  pvUci: string[];
  pvSan: string[];
}

export interface GameMove {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: string;
  to: string;
  beforeFen: string;
  afterFen: string;
}

export interface ReviewGame {
  headers: Record<string, string>;
  result: GameResult;
  startFen: string;
  finalFen: string;
  moves: GameMove[];
}

export interface BestReply {
  uci: string | null;
  san: string | null;
  pvSan: string[];
  score: EngineScore;
  evalForMover: EngineScore;
}

export interface ReviewedMove extends GameMove {
  classification: Classification;
  accuracy: number;
  winDrop: number;
  cpLoss: number;
  isBest: boolean;
  bestUci: string | null;
  bestSan: string | null;
  evalBefore: EngineScore;
  evalAfter: EngineScore;
  evalWhiteBefore: EngineScore;
  evalWhiteAfter: EngineScore;
  terminalAfter: 'checkmate' | 'draw' | null;
  winnerAfter: Color | null;
  topLinesBefore: EngineLine[];
  topLinesAfter: EngineLine[];
  bestReply: BestReply | null;
}

export type MoveCounts = Record<Classification, number>;

export interface ReviewSummary {
  accuracy: { white: number | null; black: number | null };
  counts: { white: MoveCounts; black: MoveCounts };
  keyMomentPly: number | null;
  result: GameResult;
  totalPlies: number;
}

export interface EngineStats {
  available: boolean;
  name: string;
  workers: number;
  threads: number;
  hashMB: number;
  busy: number;
  queued: number;
  error: string | null;
}

export interface PlayLevel {
  level: number;
  label: string;
  depth: number;
  movetimeMs: number;
}

export interface HealthResponse {
  ok: boolean;
  app: string;
  version: string;
  engine: EngineStats;
  limits: {
    maxReviewPlies: number;
    reviewMinDepth: number;
    reviewMaxDepth: number;
    reviewDefaultDepth: number;
    liveMaxMovetimeMs: number;
  };
  levels: PlayLevel[];
}

export interface LlmSettings {
  endpoint: string;
  model: string;
  apiKey: string;
}

export interface PlayPreferences {
  side: 'white' | 'black' | 'random';
  level: number;
  reviewDepth: number;
}

export interface BoardMoveInput {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}
