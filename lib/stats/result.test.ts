import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { gameResult, resultText } from "./result";

describe("game results", () => {
  it("credits checkmate to the side that gave it", () => {
    const c = new Chess();
    for (const m of ["f3", "e5", "g4", "Qh4#"]) c.move(m);
    assert.equal(gameResult("checkmate", c.fen(), "b"), "win");
    assert.equal(gameResult("checkmate", c.fen(), "w"), "loss");
    assert.match(resultText("checkmate", c.fen(), "b", c.history()), /you win/);
  });
  it("names the kind of draw", () => {
    const h = ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"];
    const c = new Chess();
    for (const m of h) c.move(m);
    assert.equal(gameResult("draw", c.fen(), "w"), "draw");
    assert.match(resultText("draw", c.fen(), "w", h), /three times/);
  });
  it("is null while the game is on", () => {
    assert.equal(gameResult("playing", new Chess().fen(), "w"), null);
  });
});
