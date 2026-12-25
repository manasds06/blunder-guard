/**
 * Blunder risk as daylight. A safe turn has clear morning light; the riskier
 * the turn, the lower the sun. Past the alert level it is always near sunset.
 */
import { ALERT_LOGIT } from "@/lib/coach/risk";

export type Light = "clear" | "fading" | "low";
/** November games: 1.8% of clear turns were blunders, 12.7% of fading ones, 30.9% of low ones (docs/BLUNDER_RISK.md) */
export const lightOf = (logit: number): Light =>
  logit > ALERT_LOGIT ? "low" : logit > -3 ? "fading" : "clear";

const STOPS: [number, number][] = [[-6, 0], [-3, 0.3], [ALERT_LOGIT, 0.62], [ALERT_LOGIT + 0.001, 0.86], [0, 1]];

/** 0 is morning, 1 the last light. */
export function duskOf(logit: number): number {
  if (logit <= STOPS[0]![0]) return 0;
  for (let i = 1; i < STOPS.length; i++) {
    const [a, from] = STOPS[i - 1]!, [b, to] = STOPS[i]!;
    if (logit <= b) return from + ((logit - a) / (b - a)) * (to - from);
  }
  return 1;
}
