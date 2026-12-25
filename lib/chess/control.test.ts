import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { boardControl } from "./control";

const at = (fen: string, side: "w" | "b", square: string) =>
  boardControl(fen, side).find((s) => s.square === square)!;

describe("board control", () => {
  it("is even and safe at the start, and mirrored between the sides", () => {
    const fen = new Chess().fen();
    assert.equal(boardControl(fen, "w").some((s) => s.atRisk), false);
    assert.equal(at(fen, "w", "f3").balance, 3); // two pawns and the knight
    assert.equal(at(fen, "b", "f3").balance, -3);
  });

  it("marks a piece that hangs, or that something cheaper attacks", () => {
    // White knight on e5 is attacked by the d6 pawn; it is defended by d4
    const defended = "4k3/8/3p4/4N3/3P4/8/8/4K3 w - - 0 1";
    assert.equal(at(defended, "w", "e5").atRisk, true);
    // A defended pawn attacked by a pawn is an even trade
    assert.equal(at("4k3/8/3p4/4P3/3P4/8/8/4K3 w - - 0 1", "w", "e5").atRisk, false);
    // Undefended and attacked by a rook
    assert.equal(at("4k3/8/8/r3P3/8/8/8/4K3 w - - 0 1", "w", "e5").atRisk, true);
    assert.equal(at("4k3/8/8/r3P3/8/8/8/4K3 w - - 0 1", "b", "a5").atRisk, false);
  });
});
