import assert from "node:assert/strict";
import { test } from "node:test";
import { blunderTrend } from "./aggregate";

const games = (...n: number[]) => n.map((blunders) => ({ blunders }));

test("the trend compares the last five games with the five before", () => {
  assert.equal(blunderTrend([]), null);
  assert.deepEqual(blunderTrend(games(3, 2)), { count: 2, now: 2.5, before: null });
  assert.deepEqual(blunderTrend(games(9, 9, 9, 9, 1, 1, 1, 1, 1)), { count: 5, now: 1, before: null });
  assert.deepEqual(blunderTrend(games(7, 4, 4, 4, 4, 4, 1, 1, 1, 1, 2)), { count: 5, now: 1.2, before: 4 });
});
