import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { playUci } from "@/lib/chess/moves";
import { LOCAL_PUZZLES, type PuzzleRecord } from "./bank";
import { choosePuzzle, fromLichess, isSolution, nextReview, rollDay } from "./progress";

const P = (id: string, rating: number, themes: string[] = []): PuzzleRecord => ({
  id, rating, themes, fen: "", moves: "", popularity: 0,
});

describe("choosePuzzle", () => {
  const puzzles = [P("a", 500, ["fork"]), P("b", 600), P("c", 1500, ["pin"])];
  it("serves due reviews first, but never against the theme filter", () => {
    assert.equal(choosePuzzle({ puzzles, userRating: 600, due: ["c"] })?.id, "c");
    assert.equal(choosePuzzle({ puzzles, userRating: 600, due: ["c"], themes: ["fork"] })?.id, "a");
  });
  it("does not repeat while unseen puzzles are left, then takes the oldest", () => {
    assert.equal(choosePuzzle({ puzzles, userRating: 600, recent: ["b", "a"] })?.id, "c");
    assert.equal(choosePuzzle({ puzzles, userRating: 600, recent: ["c", "b", "a"] })?.id, "a");
  });
  it("returns null for a theme nothing has, instead of an unrelated puzzle", () => {
    assert.equal(choosePuzzle({ puzzles, userRating: 600, themes: ["skewer"] }), null);
  });
});

describe("daily streak", () => {
  const meta = { dailyGoal: 10, dailyCount: 10, dailyDate: "2026-12-23", streak: 4 };
  it("survives to the day after the goal was met", () => {
    const m = rollDay(meta, new Date(2026, 11, 24, 9));
    assert.deepEqual([m.streak, m.dailyCount, m.dailyDate], [4, 0, "2026-12-24"]);
  });
  it("breaks after a missed goal or a skipped day", () => {
    assert.equal(rollDay({ ...meta, dailyCount: 3 }, new Date(2026, 11, 24)).streak, 0);
    assert.equal(rollDay(meta, new Date(2026, 11, 25)).streak, 0);
  });
});

describe("review schedule", () => {
  it("queues misses only, and graduates after the last box", () => {
    assert.equal(nextReview(undefined, true, 0), null);
    assert.equal(nextReview(undefined, false, 0)?.intervalIndex, 0);
    assert.equal(nextReview({ intervalIndex: 0 }, true, 0)?.intervalIndex, 1);
    assert.equal(nextReview({ intervalIndex: 2 }, true, 0), null);
    assert.equal(nextReview({ intervalIndex: 2 }, false, 0)?.intervalIndex, 0);
  });
});

describe("solutions", () => {
  it("plays the opponent's setup move of a Lichess puzzle", () => {
    // Lichess puzzle 00008 (database.lichess.org, CC0): Black to move plays the setup
    const p = fromLichess({
      ...P("00008", 1800),
      fen: "r6k/pp2r2p/4Rp1Q/3p4/8/1N1P2R1/PqP2bPP/7K b - - 0 24",
      moves: "f2g3 e6e7 b2b1 b3c1 b1c1 h6c1",
    });
    assert.equal(p?.fen.split(" ")[1], "w");
    assert.ok(p?.moves.startsWith("e6e7"));
  });
  it("requires the right promotion piece, but accepts any checkmate", () => {
    const fen = "8/P6k/8/8/8/8/8/K7 w - - 0 1";
    assert.equal(isSolution(fen, "a7a8q", "a7a8n"), false);
    assert.equal(isSolution(fen, "a7a8q", "a7a8q"), true);
    const two = "6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1";
    assert.equal(isSolution(two, "e1e8", "d1d8"), true);
    assert.equal(isSolution(two, "e1e8", "d1d7"), false);
  });
  it("every shipped puzzle is a legal position with a fully legal solution", () => {
    assert.ok(LOCAL_PUZZLES.length >= 3);
    assert.equal(new Set(LOCAL_PUZZLES.map((p) => p.id)).size, LOCAL_PUZZLES.length);
    for (const p of LOCAL_PUZZLES) {
      const chess = new Chess(p.fen);
      const enemyKing = chess.findPiece({ type: "k", color: chess.turn() === "w" ? "b" : "w" })[0]!;
      assert.ok(!chess.isAttacked(enemyKing, chess.turn()), `${p.id}: side not to move is in check`);
      const line = p.moves.split(" ");
      assert.equal(line.length % 2, 1, `${p.id}: must end on the solver's move`);
      for (const uci of line) assert.doesNotThrow(() => playUci(chess, uci), `${p.id} ${uci}`);
      if (p.themes.some((t) => t.startsWith("mateIn"))) assert.ok(chess.isCheckmate(), p.id);
    }
  });
});
