import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { riskApplies, riskFeatures, riskLogit, type Trees } from "./risk";

const read = (...p: string[]) => JSON.parse(readFileSync(join(process.cwd(), ...p), "utf8"));
const trees = read("public", "models", "blunder-trees.json") as Trees;
const fixture = read("lib", "coach", "__fixtures__", "blunder-risk.json") as {
  features: string[];
  cases: { fen: string; elo: number; opp: number; ply: number; cp: number; features: number[]; logit: number }[];
};

describe("blunder risk", () => {
  it("computes the same features and risk as the Python training code", () => {
    assert.deepEqual(trees.features, fixture.features);
    assert.ok(fixture.cases.length >= 80);
    for (const c of fixture.cases) {
      const got = riskFeatures(c.fen, { elo: c.elo, opponentElo: c.opp, ply: c.ply, cp: c.cp });
      got.forEach((v, j) =>
        assert.ok(Math.abs(v - c.features[j]!) < 1e-5, `${trees.features[j]}: ${v} vs ${c.features[j]} in ${c.fen}`),
      );
      assert.ok(Math.abs(riskLogit(trees, got) - c.logit) < 1e-4, c.fen);
    }
  });

  it("stays quiet in the opening and in decided games", () => {
    assert.equal(riskApplies(4, 0), false);
    assert.equal(riskApplies(20, 1500), false);
    assert.equal(riskApplies(20, -300), true);
  });
});
