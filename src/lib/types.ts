export type Color = 'w' | 'b';
export type Orientation = 'white' | 'black';
export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export type Classification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface EngineScore {
  type: 'cp' | 'mate';
  value: number;
}

export interface EngineWdl {
  win: number;
  draw: number;
  loss: number;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  score: EngineScore;
  wdl?: EngineWdl;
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
  epLoss: number;
  cpLoss: number;
  winBefore: number;
  winAfter: number;
  epBefore: number;
  epAfter: number;
  isBest: boolean;
  bestUci: string | null;
  bestSan: string | null;
  evalBefore: EngineScore;
  evalAfter: EngineScore;
  evalWhiteBefore: EngineScore;
  evalWhiteAfter: EngineScore;
  classificationRaw?: string;
  classificationEngine?: string;
  winPercentLoss?: number | null;
  terminalAfter: 'checkmate' | 'draw' | null;
  winnerAfter: Color | null;
  topLinesBefore: EngineLine[];
  topLinesAfter: EngineLine[];
  bestReply: BestReply | null;
  isBook: boolean;
  legalMoveCount: number;
  isRecapture: boolean;
  materialLost: number;
  isSacrifice: boolean;
  sacrificeSquares?: string[];
  sacrificePoisoned?: boolean;
  movedToSafety?: boolean;
}

export type MoveCounts = Record<Classification, number>;

export interface AccuracyBreakdownSide {
  weighted: number;
  harmonic: number;
  value: number;
}

export interface ReviewSummary {
  accuracy: { white: number | null; black: number | null };
  accuracyBreakdown?: {
    white: AccuracyBreakdownSide | null;
    black: AccuracyBreakdownSide | null;
  };
  accuracyNote?: string;
  counts: { white: MoveCounts; black: MoveCounts };
  keyMomentPly: number | null;
  result: GameResult;
  totalPlies: number;
}

export interface EngineCacheStats {
  size: number;
  maxEntries: number;
  hits: number;
  misses: number;
}

export interface EngineStats {
  available: boolean;
  name: string;
  author?: string | null;
  nnue?: string | null;
  workers: number;
  threads: number;
  hashMB: number;
  busy: number;
  queued: number;
  cache?: EngineCacheStats;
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
  classifier?: {
    name: string;
    version: string;
    module: string;
    license: string;
  };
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
  showArrow: boolean;
  animatePieces: boolean;
  animationMs: number;
  replaySpeed: number;
}

export type BoardPreferences = Pick<
  PlayPreferences,
  'showArrow' | 'animatePieces' | 'animationMs' | 'replaySpeed'
>;

export interface BoardMoveInput {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}
