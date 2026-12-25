import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parsePgn } from "./pgn";

const moves = (pgn: string) => parsePgn(pgn).moves.join(" ");

describe("parsePgn on messy pastes", () => {
  it("handles Chess.com clocks, and brackets inside headers and comments", () => {
    const g = parsePgn(
      `[Event "Live Chess"]\r\n[White "a (b)"]\r\n[Result "0-1"]\r\n\r\n1. f3 {[%clk 0:09:58.1]} 1... e5 {[%clk 0:09:55]} 2. g4 {hmm (oops)} 2... Qh4# 0-1`,
    );
    assert.equal(g.moves.join(" "), "f3 e5 g4 Qh4#");
    assert.equal(g.headers.White, "a (b)");
    assert.equal(g.warning, undefined);
  });
  it("skips nested variations, NAGs and annotation marks", () => {
    assert.equal(
      moves("1. e4 e5 (1... c5 2. Nf3 (2. c3 d5) 2... d6) 2. Nf3 $1 Nc6 3. Bb5!? a6 *"),
      "e4 e5 Nf3 Nc6 Bb5 a6",
    );
  });
  it("skips ; comments to the end of the line", () => {
    assert.equal(moves("1. e4 e5 ; best by test\n2. Nf3 Nc6 *"), "e4 e5 Nf3 Nc6");
  });
  it("reads castling written with zeros, and a game on one line", () => {
    assert.equal(
      moves(`[Event "x"] [Site "y"] 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.0-0 Nf6 1-0`),
      "e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6",
    );
  });
  it("starts from a FEN header", () => {
    const g = parsePgn(
      `[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Ke7 2. e5 Ke6 *`,
    );
    assert.equal(g.moves.length, 4);
    assert.match(g.startFen, /^4k3/);
  });
  it("says where it stopped instead of silently cutting the game", () => {
    const g = parsePgn("1. e4 e5 2. Nf3 Nc6 3. Bb9 a6 4. Ba4 Nf6");
    assert.equal(g.moves.length, 4);
    assert.match(g.warning ?? "", /3\. Bb9/);
  });
  it("uses the first of several games and says so", () => {
    const g = parsePgn(`[Event "A"]\n\n1. e4 e5 2. Nf3 1-0\n\n[Event "B"]\n\n1. d4 d5 1-0`);
    assert.equal(g.moves.join(" "), "e4 e5 Nf3");
    assert.match(g.warning ?? "", /first/);
    assert.match(parsePgn("1. e4 e5 1-0 1. d4 d5 0-1").warning ?? "", /first/);
  });
  it("rejects text with no moves", () => {
    assert.throws(() => parsePgn("hello this is not a game"), /Could not parse/);
    assert.throws(() => parsePgn(`[Event "x"]\n\n*`), /Could not parse/);
  });
});
