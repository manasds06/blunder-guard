import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BOT_ELOS,
  getBotLevel,
  moveWeights,
  pickWeighted,
  STYLES,
  moveValue,
} from "./botLevels";

const share = (w: number[], i: number) => w[i]! / w.reduce((a, b) => a + b, 0);

describe("botLevels", () => {
  it("covers 400–2000 in 200 steps", () => {
    assert.deepEqual(BOT_ELOS, [400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000]);
  });

  it("makes every sampled level steadier than the one below", () => {
    const temps = [400, 600, 800, 1000, 1200].map((e) => getBotLevel(e).temperature!);
    for (let i = 1; i < temps.length; i++) assert.ok(temps[i]! < temps[i - 1]!);
  });

  it("uses UCI_LimitStrength for 1400+", () => {
    const high = getBotLevel(1600);
    assert.equal(high.limitStrength, true);
    assert.equal(high.temperature, undefined);
    assert.equal(high.movetime, 800);
  });

  it("gives in-between ratings the nearest level, not Stockfish's 1320 floor", () => {
    assert.equal(getBotLevel(700).elo, 600);
    assert.equal(getBotLevel(1150).elo, 1200);
    assert.equal(getBotLevel(1400).elo, 1400);
  });

  it("scores mates and level positions", () => {
    assert.equal(moveValue({ cp: 0 }), 0.5);
    assert.ok(moveValue({ mate: 1 }) > moveValue({ mate: 3 }));
    assert.ok(moveValue({ mate: 9 }) > moveValue({ cp: 9000 }));
    assert.ok(moveValue({ mate: -1 }) < moveValue({ mate: -3 }));
  });

  it("finishes a won game instead of drifting", () => {
    // Mate in one among 29 other moves that keep a queen-and-rook lead
    const moves = [{ mate: 1 }, ...Array<{ cp: number }>(29).fill({ cp: 1500 })].map((l) => ({
      value: moveValue(l),
      tactical: false,
    }));
    const finds = (elo: number) => share(moveWeights(moves, getBotLevel(elo).temperature!), 0);
    assert.ok(finds(400) > 0.3);
    assert.ok(finds(1200) > 0.9);
  });

  it("hangs a queen more often at 400 than at 1200, but rarely at either", () => {
    const moves = [0.5, 0.5, 0.48, 0.1].map((value) => ({ value, tactical: false }));
    const at = (elo: number) => share(moveWeights(moves, getBotLevel(elo).temperature!), 3);
    assert.ok(at(400) > at(1200));
    assert.ok(at(400) < 0.1);
  });

  it("aggressive likes captures and checks, solid avoids them", () => {
    const moves = [
      { value: 0.5, tactical: true },
      { value: 0.5, tactical: false },
    ];
    assert.equal(share(moveWeights(moves, 0.05, "balanced"), 0), 0.5);
    assert.equal(share(moveWeights(moves, 0.05, "aggressive"), 0), 0.75);
    assert.equal(share(moveWeights(moves, 0.05, "solid"), 0), 0.25);
    assert.ok(STYLES.aggressive.heat > 0);
  });

  it("pickWeighted follows the weights and stays in range", () => {
    assert.equal(pickWeighted([1, 1, 2], 0), 0);
    assert.equal(pickWeighted([1, 1, 2], 0.3), 1);
    assert.equal(pickWeighted([1, 1, 2], 0.9), 2);
    assert.equal(pickWeighted([1, 1, 2], 0.9999999), 2);
    assert.equal(pickWeighted([0, 1], 0), 1);
  });
});
