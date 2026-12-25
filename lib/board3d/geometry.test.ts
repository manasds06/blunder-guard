import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HEIGHT, PIECE_TYPES, buildPieces } from "./geometry";

describe("chess set", () => {
  const set = buildPieces();
  for (const t of PIECE_TYPES)
    it(`${t} is sound: fits its square, stands on it, and has clean surfaces`, () => {
      const { position, normal, index } = set[t];
      assert.ok([...position, ...normal].every(Number.isFinite));
      assert.ok(Math.max(...index) < position.length / 3);
      const xs = position.filter((_, i) => i % 3 !== 1), ys = position.filter((_, i) => i % 3 === 1);
      assert.ok(Math.max(...xs.map(Math.abs)) < 0.46);
      assert.ok(Math.abs(Math.min(...ys)) < 1e-6);
      assert.ok(Math.abs(Math.max(...ys) - HEIGHT[t]) < 0.03, `${Math.max(...ys)}`);
      for (let i = 0; i < normal.length; i += 3)
        assert.ok(Math.abs(Math.hypot(normal[i]!, normal[i + 1]!, normal[i + 2]!) - 1) < 1e-3);
    });
});
