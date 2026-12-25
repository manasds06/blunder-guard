/**
 * Where the two sides clash, as heat on the board. Counts attackers only: it
 * uses no engine and knows nothing about good moves.
 */
import { Chess, SQUARES } from "chess.js";
import { ALERT_LOGIT } from "@/lib/coach/risk";

/** Quiet to contested. The last three are "hot". */
export const BANDS = [
  "#2f2383", "#45228f", "#6c2199", "#9a248f", "#c93073", "#ea4f4d", "#fb8a35", "#ffc13d", "#fff1a1",
] as const;
export const HOT_BAND = 6;
/** Text that reads well on a band */
export const inkOn = (band: number) => (band >= HOT_BAND ? "#24103a" : "#ffffff");

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 } as const;
/** The field value that reaches the hottest band; about 1 position in 20 gets there */
const TOP = 4.2;

/** Heat of each square, a8 to h1. */
export function squareHeat(fen: string): number[] {
  const chess = new Chess(fen);
  return SQUARES.map((square) => {
    const white = chess.attackers(square, "w");
    const black = chess.attackers(square, "b");
    const piece = chess.get(square);
    let loose = 0;
    if (piece && piece.type !== "k") {
      const [guards, hitters] = piece.color === "w" ? [white, black] : [black, white];
      const cheapest = Math.min(...hitters.map((h) => VALUE[chess.get(h)!.type]));
      if (hitters.length > 0 && (guards.length === 0 || cheapest < VALUE[piece.type])) loose = 1;
    }
    return 1.15 * Math.min(white.length, black.length) + 0.12 * (white.length + black.length) + 1.6 * loose;
  });
}

/** Field value where each band after the first begins */
const STARTS = BANDS.slice(1).map((_, i) => TOP * ((i + 1) / (BANDS.length - 1)) ** 1.25);

const kernels = new Map<number, Float32Array>();
function kernel(size: number): Float32Array {
  let k = kernels.get(size);
  if (!k) {
    k = new Float32Array(size * 8);
    for (let p = 0; p < size; p++)
      for (let c = 0; c < 8; c++) k[p * 8 + c] = Math.exp(-((((p + 0.5) / size) * 8 - c - 0.5) ** 2) / 0.75);
    kernels.set(size, k);
  }
  return k;
}

/** Square heat blurred over a size × size picture, as band numbers. */
export function heatBands(heat: number[], size: number, flip = false): Uint8Array {
  const k = kernel(size);
  const out = new Uint8Array(size * size);
  const row = new Float32Array(8);
  for (let y = 0; y < size; y++) {
    for (let c = 0; c < 8; c++) {
      row[c] = 0;
      for (let r = 0; r < 8; r++) {
        const i = r * 8 + c;
        row[c]! += k[y * 8 + r]! * heat[flip ? 63 - i : i]!;
      }
    }
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (let c = 0; c < 8; c++) v += k[x * 8 + c]! * row[c]!;
      let band = 0;
      while (band < STARTS.length && v >= STARTS[band]!) band++;
      out[y * size + x] = band;
    }
  }
  return out;
}

/** The same colors for blunder risk: hot exactly when the app would call the position tricky. */
export function riskBand(logit: number): number {
  if (logit > ALERT_LOGIT) return Math.min(BANDS.length - 1, HOT_BAND + Math.floor((logit - ALERT_LOGIT) / 0.5));
  return Math.max(0, Math.min(HOT_BAND - 1, Math.floor(((logit + 6) / (ALERT_LOGIT + 6)) * HOT_BAND)));
}

export type Temperature = "hot" | "warm" | "cool";
export const temperature = (logit: number): Temperature =>
  logit > ALERT_LOGIT ? "hot" : logit > -3 ? "warm" : "cool";
