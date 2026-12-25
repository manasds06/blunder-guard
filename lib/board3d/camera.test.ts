import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { meet, sightLine, squareAt, squareCenter, toBox } from "./camera";

describe("board camera", () => {
  it("finds the square under every point it draws, from both sides", () => {
    for (const flip of [false, true])
      for (const f of "abcdefgh")
        for (let r = 1; r <= 8; r++) {
          const [x, z] = squareCenter(`${f}${r}`, flip);
          for (const [dx, dz] of [[0, 0], [0.45, -0.45], [-0.45, 0.45]] as const) {
            const [bx, by] = toBox([x + dx, 0, z + dz]);
            assert.ok(bx > 0 && bx < 1 && by > 0 && by < 1);
            assert.equal(squareAt(...meet(sightLine(bx, by), 0), flip), `${f}${r}`);
          }
        }
  });
  it("puts White at the bottom left for White and the top right for Black", () => {
    const [ax, ay] = toBox([squareCenter("a1", false)[0], 0, squareCenter("a1", false)[1]]);
    assert.ok(ax < 0.5 && ay > 0.5);
    const [bx, by] = toBox([squareCenter("a1", true)[0], 0, squareCenter("a1", true)[1]]);
    assert.ok(bx > 0.5 && by < 0.5);
  });
});
