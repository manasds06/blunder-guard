/**
 * Maps a bot's rating label → how it chooses moves.
 *
 * - 400–1200: score EVERY legal move with a small search, then pick at random,
 *   favouring good moves. The temperature decides how much. It is tuned so the
 *   bot gives away as much win probability per move as real Lichess players of
 *   that rating do (ml/calibrate_bots.py, docs/BOT_RATINGS.md).
 * - 1400–2000: Stockfish's native UCI_LimitStrength + UCI_Elo.
 */
import type { BotStyle, EvalLine } from "./types";

export type BotLevel = {
  elo: number;
  /** Sampling temperature in win probability; higher = weaker. Unset = Stockfish picks */
  temperature?: number;
  /** Search budget by nodes, so a slow phone and a fast laptop play equally well */
  nodes?: number;
  movetime?: number;
  /** Use Stockfish's own UCI_LimitStrength */
  limitStrength: boolean;
};

const BOT_NODES = 20_000;

const LOW_LEVELS: BotLevel[] = [
  { elo: 400, temperature: 0.092, nodes: BOT_NODES, limitStrength: false },
  { elo: 600, temperature: 0.08, nodes: BOT_NODES, limitStrength: false },
  { elo: 800, temperature: 0.067, nodes: BOT_NODES, limitStrength: false },
  { elo: 1000, temperature: 0.055, nodes: BOT_NODES, limitStrength: false },
  { elo: 1200, temperature: 0.046, nodes: BOT_NODES, limitStrength: false },
];

/**
 * A style changes which moves the bot likes, which also changes how many
 * mistakes it makes; this factor on the temperature cancels that out.
 */
export const STYLES: Record<BotStyle, { tactical: number; heat: number }> = {
  balanced: { tactical: 1, heat: 1 },
  speedy: { tactical: 1, heat: 1 },
  aggressive: { tactical: 3, heat: 1.13 },
  solid: { tactical: 1 / 3, heat: 0.88 },
};

const HIGH_ELOS = [1400, 1600, 1800, 2000] as const;

export const BOT_ELOS: number[] = [
  ...LOW_LEVELS.map((l) => l.elo),
  ...HIGH_ELOS,
];

export function getBotLevel(elo: number): BotLevel {
  // In-between ratings (Manas-Bot is 700) take the nearest level, the weaker on a tie
  if (elo <= 1300) {
    return LOW_LEVELS.reduce((a, b) => (Math.abs(b.elo - elo) < Math.abs(a.elo - elo) ? b : a));
  }

  // Clamp high Elo into Stockfish's LimitStrength range (≈1320–3190)
  const clamped = Math.max(1320, Math.min(2000, elo));
  return {
    elo: clamped,
    movetime: 800,
    limitStrength: true,
  };
}

/**
 * How good a move looks to a sampling bot: Lichess's win probability, plus a
 * little for material and quick mates. Without that extra, every move in a won
 * game looks equally good (99% is 99%) and the bot drifts instead of winning.
 */
export function moveValue(line: Pick<EvalLine, "cp" | "mate">): number {
  const cp =
    line.mate != null
      ? Math.sign(line.mate || -1) * (3000 + 4000 / Math.max(1, Math.abs(line.mate)))
      : Math.max(-3000, Math.min(3000, line.cp ?? 0));
  return 1 / (1 + Math.exp(-0.00368208 * cp)) + 0.00005 * cp;
}

/** How likely each move is: exp(-value given up / temperature), times the style's taste. */
export function moveWeights(
  moves: { value: number; tactical: boolean }[],
  temperature: number,
  style: BotStyle = "balanced",
): number[] {
  const { tactical, heat } = STYLES[style];
  const best = Math.max(...moves.map((m) => m.value));
  return moves.map(
    (m) => Math.exp((m.value - best) / (temperature * heat)) * (m.tactical ? tactical : 1),
  );
}

/** Picks an index with probability proportional to its weight. */
export function pickWeighted(weights: number[], random = Math.random()): number {
  let r = random * weights.reduce((a, w) => a + w, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]!;
    if (r < 0) return i;
  }
  return weights.length - 1;
}
