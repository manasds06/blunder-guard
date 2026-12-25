/**
 * Shared engine types.
 * Pattern: plain data contracts so every EngineProvider speaks the same language.
 */

export type BotStyle = "aggressive" | "solid" | "speedy" | "balanced";

export type EngineMove = {
  /** UCI move string, e.g. "e2e4" or "e7e8q" */
  uci: string;
  /** Optional SAN if the caller already converted it */
  san?: string;
};

export type EvalLine = {
  /** Centipawns from the side-to-move perspective (Stockfish convention) */
  cp?: number;
  mate?: number;
  /** Principal variation as UCI moves */
  pv: string[];
  multipv: number;
};

export type Evaluation = {
  cp?: number;
  mate?: number;
  bestLine: string[];
  depth: number;
  multipv?: EvalLine[];
};

export type MoveOptions = {
  /** Soft time budget in ms */
  movetime?: number;
  depth?: number;
  /** Search budget in nodes: the same strength on any device */
  nodes?: number;
  /** Set for weak bots: sample among all legal moves at this temperature (see botLevels.ts) */
  temperature?: number;
  /** Which moves a sampling bot prefers */
  style?: BotStyle;
  /** Target Elo: UCI_LimitStrength (1320–2000) for Stockfish; the rating the human-bot plays as */
  elo?: number;
  /** Human-bot only: the opponent's (player's) rating, a model input */
  opponentElo?: number;
  /** When true, enable UCI_LimitStrength + UCI_Elo */
  limitStrength?: boolean;
};

export type EvalOptions = {
  movetime?: number;
  nodes?: number;
  depth?: number;
  multipv?: number;
};

/** Thrown by providers that only predict moves (e.g. Phase 6 ONNX bot). */
export class NotSupportedError extends Error {
  constructor(feature: string) {
    super(`NotSupported: ${feature}`);
    this.name = "NotSupportedError";
  }
}
