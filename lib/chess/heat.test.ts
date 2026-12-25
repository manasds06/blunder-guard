import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ALERT_LOGIT } from "@/lib/coach/risk";
import { HOT_BAND, heatBands, riskBand, squareHeat, temperature } from "./heat";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const at = (fen: string, square: string) =>
  squareHeat(fen)[(8 - Number(square[1])) * 8 + square.charCodeAt(0) - 97]!;

describe("board heat", () => {
  it("is cool at the start and the same from both sides", () => {
    const heat = squareHeat(START);
    assert.ok(Math.max(...heatBands(heat, 40)) <= 2);
    heat.forEach((h, i) => assert.equal(h, heat[(7 - (i >> 3)) * 8 + (i & 7)]));
  });

  it("is hotter where a piece hangs", () => {
    const attacked = "4k3/8/8/r3P3/8/8/8/4K3 w - - 0 1";
    const safe = "4k3/8/8/r3P3/3P4/8/8/4K3 w - - 0 1";
    assert.ok(at(attacked, "e5") > at(safe, "e5"));
    assert.ok(at(attacked, "e5") > at(attacked, "h1"));
  });

  it("turns the picture around for Black", () => {
    const heat = squareHeat("4k3/8/8/r3P3/8/8/8/4K3 w - - 0 1");
    assert.deepEqual([...heatBands(heat, 24, true)], [...heatBands(heat, 24)].reverse());
  });

  it("calls a turn hot exactly when the app warns about it", () => {
    for (const [logit, hot] of [[ALERT_LOGIT + 0.001, true], [ALERT_LOGIT, false], [-9, false], [3, true]] as const) {
      assert.equal(riskBand(logit) >= HOT_BAND, hot);
      assert.equal(temperature(logit) === "hot", hot);
    }
  });
});
