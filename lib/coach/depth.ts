/**
 * Blunder risk drawn as water depth: the riskier the position, the shallower.
 * The model ranks positions well but its percentages run low
 * (docs/BLUNDER_RISK.md), so depth is a picture and never a number.
 */
import { ALERT_LOGIT } from "./risk";

const AGROUND = 0;
const DEEPEST = -6;

/** 0 = aground, 1 = as deep as it gets */
export const depthOf = (logit: number) =>
  Math.max(0, Math.min(1, (AGROUND - logit) / (AGROUND - DEEPEST)));

export const ALERT_DEPTH = depthOf(ALERT_LOGIT);

export type Water = "shallow" | "middling" | "deep";
export const waterAt = (logit: number): Water =>
  logit > ALERT_LOGIT ? "shallow" : logit > -3 ? "middling" : "deep";
