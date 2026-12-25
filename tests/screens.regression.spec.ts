import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";
import { LOCAL_PUZZLES } from "../lib/puzzles/bank";
import { drag, seedGame, tap } from "./helpers";

for (const path of ["/", "/play", "/puzzles", "/analyze", "/openings", "/dashboard"]) {
  test(`${path} fits a phone without sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(path);
    await page.waitForTimeout(500);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(375);
  });
}

const only = (id: string) => LOCAL_PUZZLES.find((p) => p.id === id)!;

test("a multi-move puzzle plays the reply and finishes", async ({ page }) => {
  const puzzle = LOCAL_PUZZLES.find((p) => p.moves.split(" ").length === 3 && !/[qrbn]( |$)/.test(p.moves))!;
  await page.route("**/api/puzzles", (r) => r.fulfill({ json: { puzzles: [puzzle] } }));
  await page.goto("/puzzles");
  const status = page.getByTestId("puzzle-status");
  await expect(status).toHaveText("find the best move");
  const [a, , c] = puzzle.moves.split(" ") as [string, string, string];
  await tap(page, a.slice(0, 2), a.slice(2, 4));
  await expect(status).toHaveText("correct — keep going");
  await tap(page, c.slice(0, 2), c.slice(2, 4));
  await expect(status).toContainText("solved");
});

test("a wrong answer shows the solution, and an underpromotion is not a queen", async ({ page }) => {
  await page.route("**/api/puzzles", (r) => r.fulfill({ json: { puzzles: [only("local-hanging-queen")] } }));
  await page.goto("/puzzles");
  await expect(page.getByTestId("puzzle-status")).toHaveText("find the best move");
  await tap(page, "b1", "c3");
  await expect(page.getByTestId("puzzle-status")).toHaveText("Nc3 is incorrect — solution: Nxd4");

  const fen = "8/P6k/8/8/8/8/8/K7 w - - 0 1";
  expect(new Chess(fen).moves()).toContain("a8=Q");
  await page.unroute("**/api/puzzles");
  await page.route("**/api/puzzles", (r) =>
    r.fulfill({ json: { puzzles: [{ id: "promo", fen, moves: "a7a8q", rating: 600, themes: [], popularity: 0 }] } }),
  );
  await page.reload();
  await expect(page.getByTestId("puzzle-status")).toHaveText("find the best move");
  await tap(page, "a7", "a8");
  await page.getByTestId("promote-q").click();
  await expect(page.getByTestId("puzzle-status")).toHaveText("solved — a8=Q");
});

test("ticking a theme does not throw away the current puzzle", async ({ page }) => {
  await page.goto("/puzzles");
  await expect(page.getByTestId("puzzle-status")).toHaveText("find the best move");
  const board = () => page.locator("[data-square]").evaluateAll((els) =>
    els.map((e) => e.querySelector("[data-piece]")?.getAttribute("data-piece") ?? "-").join(""));
  // Pieces slide in from the starting position; wait until they settle
  let before = "";
  await expect(async () => {
    const last = before;
    before = await board();
    expect(before).toBe(last);
  }).toPass({ intervals: [400], timeout: 10_000 });
  await page.getByRole("button", { name: "Mate in 2" }).click();
  await page.waitForTimeout(500);
  expect(await board()).toBe(before);
});

test("analysis looks at the chosen side and admits when a PGN is broken", async ({ page }) => {
  await page.goto("/analyze");
  await page.getByTestId("pgn-input").fill("1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5 4. Zz9 d6");
  await page.getByTestId("analyze-color").getByText("Black").click();
  await page.getByTestId("analyze-btn").click();
  await expect(page.getByTestId("pgn-warning")).toContainText("4. Zz9", { timeout: 40_000 });
  await expect(page.getByTestId("move-list").getByText("f6", { exact: true })).toBeVisible();
});

test("openings explain the move that was played; illegal drops are ignored", async ({ page }) => {
  await page.goto("/openings");
  await page.getByRole("button", { name: /Scandinavian/ }).click();
  await drag(page, "d7", "d5");
  await expect(page.getByText(/Immediate challenge/)).toBeVisible();
  await drag(page, "d8", "a8");
  await expect(page.getByTestId("opening-status")).toHaveText("Good — keep going");
  await drag(page, "d8", "d5");
  await expect(page.getByText(/Take the pawn back/)).toBeVisible();
  await drag(page, "d5", "e5");
  await expect(page.getByTestId("opening-status")).toContainText("Qa5");
});

test("on the home page the same position gets safer as the rating rises", async ({ page }) => {
  await page.goto("/");
  const light = page.getByTestId("home-light");
  await expect(light).toContainText("often blunder");
  await page.locator("#home-elo").fill("6");
  await expect(page.getByText("Rated 1800")).toBeVisible();
  await expect(light).toContainText("rarely blunder");
});

test("the home page game can be paused", async ({ page }) => {
  await page.goto("/");
  const pause = page.getByRole("button", { name: "Pause" });
  await pause.click();
  await page.waitForTimeout(600); // let the last move finish sliding
  const pieces = () => page.locator("[data-board=opera] [data-square]").evaluateAll((els) =>
    els.map((e) => e.querySelector("[data-piece]")?.getAttribute("data-piece") ?? "-").join(""));
  const before = await pieces();
  expect(before.length).toBeGreaterThan(64);
  await page.waitForTimeout(1800);
  expect(await pieces()).toBe(before);
});

test("the home page offers to continue an unfinished game", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Play a game" })).toBeVisible();
  await seedGame(page, ["e4", "e5"]);
  await page.goto("/");
  await page.getByRole("link", { name: "Continue your game" }).click();
  await expect(page.getByTestId("move-list")).toHaveText("1.e4e5");
});

test("the dashboard guides a new player, and shows the trend once there are games", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your progress will show up here");
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => {
      const q = indexedDB.open("blunder-guard-stats");
      q.onsuccess = () => ok(q.result);
    });
    const t = db.transaction("gameStats", "readwrite");
    [6, 4, 5, 3, 4, 3, 2, 3, 1, 1].forEach((blunders, i) =>
      t.objectStore("gameStats").put({ id: `g${i}`, result: i % 3 ? "win" : "loss", botElo: i < 5 ? 600 : 800, blunders, date: Date.now() - (10 - i) * 864e5 }));
    await new Promise((ok) => (t.oncomplete = ok));
    db.close();
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 blunders a game");
  await expect(page.getByText("down from 4.4 in the 5 before")).toBeVisible();
  await page.getByRole("button", { name: /: 6 blunders/ }).hover();
  await expect(page.locator("figcaption").first()).toContainText("6 blunders against a 600 opponent");
});
