import { test, expect, type Page } from "@playwright/test";
import { drag, moves, newOpponent, openPlay, seedGame, setting, tap } from "./helpers";

// 2000 Elo thinks for 800 ms, long enough to interrupt
const strongBot = (page: Page) => newOpponent(page, { elo: "2000" });

test("resigning while the bot thinks ends the game for good", async ({ page }) => {
  await openPlay(page);
  await strongBot(page);
  await drag(page, "e2", "e4");
  await expect(page.getByTestId("game-status")).toHaveText("thinking");
  await page.getByRole("button", { name: "Resign" }).click();
  await page.waitForTimeout(2000);
  await expect(page.getByTestId("game-status")).toHaveText("you resigned");
  await expect(moves(page)).toHaveText("1.e4");
});

test("switching to Black while the bot thinks still gets a first move", async ({ page }) => {
  await openPlay(page);
  await strongBot(page);
  await drag(page, "e2", "e4");
  await expect(page.getByTestId("game-status")).toHaveText("thinking");
  await newOpponent(page, { color: "Black" });
  await expect(moves(page)).toHaveText(/^1\.\S+$/, { timeout: 10_000 });
  await expect(page.getByTestId("turn-indicator")).toHaveText("your turn");
});

test("a move still being checked is not played into a new game", async ({ page }) => {
  await seedGame(page, ["e4", "e5"]);
  await drag(page, "g1", "f3");
  await page.getByTestId("new-game").click();
  await page.waitForTimeout(1500);
  await expect(moves(page)).toHaveText("");
});

test("a refresh keeps the opponent", async ({ page }) => {
  await openPlay(page);
  await newOpponent(page, { bot: "bot-human" });
  await drag(page, "e2", "e4");
  await expect(moves(page)).toHaveText(/1\.e4\S+/, { timeout: 15_000 });
  await openPlay(page);
  await expect(page.getByTestId("open-opponent")).toContainText("Human-like bot");
  await newOpponent(page, { bot: "persona-rex" });
  await page.waitForTimeout(300);
  await openPlay(page);
  await expect(page.getByText("800 elo, aggressive")).toBeVisible();
});

test("the coach forgets moves that were taken back", async ({ page }) => {
  await seedGame(page, ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"]);
  const judged = moves(page).locator("[data-verdict]");
  await expect(judged.last()).toHaveText("Bc4", { timeout: 20_000 });
  await page.getByTestId("takeback").click();
  await page.getByTestId("takeback").click();
  await expect(moves(page)).toHaveText("1.e4e5");
  await expect(judged).toHaveText(["e4"]);
  await tap(page, "d2", "d4");
  await expect(judged).toHaveText(["e4", "d4"], { timeout: 20_000 });
});

test("promotion asks for a piece", async ({ page }) => {
  await seedGame(page, ["a4", "b5", "axb5", "a6", "bxa6", "Bb7", "axb7", "Nc6"]);
  // A drag before the board is ready is lost, so repeat until the picker opens
  await expect(async () => {
    await drag(page, "b7", "a8");
    await expect(page.getByTestId("promote-n")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await page.getByTestId("promote-n").click();
  // A knight here may trip the blunder check; that is fine
  const anyway = page.getByTestId("blunder-check-anyway");
  await expect(async () => {
    if (await anyway.isVisible()) await anyway.click();
    await expect(moves(page)).toContainText("bxa8=N", { timeout: 200 });
  }).toPass({ timeout: 15_000 });
});

test("a win is announced, recorded and can be analyzed later", async ({ page }) => {
  await seedGame(page, ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6"]);
  await tap(page, "h5", "f7");
  await expect(page.getByTestId("game-status")).toHaveText("checkmate — you win");
  await expect(page.getByTestId("biggest-lesson")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("new-game").click();
  await page.goto("/dashboard");
  await expect(page.getByText("100% (1/1)")).toBeVisible();
  await page.goto("/analyze");
  await page.getByRole("button", { name: "Analyze my last game" }).click();
  await expect(page.getByTestId("pgn-input")).toHaveValue(/Qxf7#/);
});

test("the game still works when the browser blocks storage", async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("blocked", "SecurityError");
    };
  });
  await openPlay(page);
  await tap(page, "e2", "e4");
  await expect(moves(page)).toHaveText(/1\.e4\S+/, { timeout: 15_000 });
  await expect(page.getByTestId("coach-verdict")).toBeVisible();
});

/** A model that finds every position risky (or none), so the test doesn't depend on the engine. */
const stubRisk = (page: Page, base: number) =>
  page.route("**/models/blunder-trees.json", (r) =>
    r.fulfill({ json: { features: [], depth: 1, base, edges: Array(33).fill([]), trees: [] } }),
  );
const QUIET_GAME = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"];

test("a tricky position is announced, and the alert can be turned off", async ({ page }) => {
  await stubRisk(page, 5);
  await seedGame(page, QUIET_GAME);
  const alert = page.getByTestId("risk-alert");
  await expect(alert).toContainText("Tricky position");
  await expect(page.getByTestId("turn-light")).toContainText("The sun is low");
  await expect(page.getByTestId("game-board")).toHaveAttribute("data-low", "true");
  const barHeight = () => page.getByTestId("risk-alert").evaluate((e) => e.parentElement!.parentElement!.offsetHeight);
  const withAlert = await barHeight();
  await setting(page, "blunder-check-toggle", false);
  // The next turn stays quiet, even though this model calls everything risky
  await tap(page, "d2", "d3");
  await expect(moves(page)).toContainText(/4\.d3\S+/, { timeout: 15_000 });
  await page.waitForTimeout(1000);
  await expect(alert).toBeEmpty();
  expect(await barHeight()).toBe(withAlert); // showing the alert must not move the board
  // Taking the move back returns to the risky position
  await page.getByTestId("takeback").click();
  await expect(alert).toContainText("Tricky position");
  await setting(page, "risk-alerts-toggle", false);
  await expect(alert).toBeEmpty();
  await openPlay(page);
  await expect(page.getByTestId("turn-indicator")).toHaveText("your turn");
  await page.waitForTimeout(1000);
  await expect(alert).toBeEmpty();
});

test("a safe position shows no alert, and neither does the opening", async ({ page }) => {
  await stubRisk(page, -5);
  await seedGame(page, QUIET_GAME);
  await expect(page.getByTestId("turn-light")).toContainText("Clear morning");
  await expect(page.getByTestId("risk-alert")).toBeEmpty();
  await expect(page.getByTestId("game-board")).not.toHaveAttribute("data-low");
  // Fresh page, first move, and a model that would call anything risky
  await page.unroute("**/models/blunder-trees.json");
  await stubRisk(page, 5);
  await page.getByTestId("new-game").click();
  await expect(moves(page)).not.toContainText("e4");
  await page.waitForTimeout(500); // let the new game be saved
  await openPlay(page);
  await expect(moves(page)).not.toContainText("e4");
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("risk-alert")).toBeEmpty();
});

const dusk = (page: Page) => page.evaluate(() => Number(document.documentElement.style.getPropertyValue("--dusk")));

test("the 3D board draws every piece where the game says it is", async ({ page }) => {
  await openPlay(page);
  const canvas = page.locator('[data-board="play"] canvas');
  await expect(canvas).toHaveAttribute("data-settled", "true", { timeout: 20_000 });
  expect(await dusk(page)).toBe(0);
  await expect(page.locator('[data-board="play"] [data-piece]')).toHaveCount(32);
});

test("a piece can be moved with the keyboard", async ({ page }) => {
  await openPlay(page);
  await page.getByRole("button", { name: "e2, white pawn" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "e4, can move here" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-square="e4"] [data-piece="wP"]')).toHaveCount(1, { timeout: 15_000 });
});

test("a tall piece can be picked up by its head", async ({ page }) => {
  await seedGame(page, ["e4", "e5", "d4", "d5"]);
  // The queen's head stands in front of d2, which is empty now and one of its moves
  const [d1, d2] = [(await page.locator('[data-square="d1"]').boundingBox())!, (await page.locator('[data-square="d2"]').boundingBox())!];
  await page.mouse.click(d1.x + d1.width / 2, d2.y + d2.height * 0.8);
  await expect(page.locator('[data-square="d1"]')).toHaveAttribute("aria-pressed", "true");
});

test("the flat board setting is remembered, and moves work there too", async ({ page }) => {
  await openPlay(page);
  await setting(page, "flat-toggle", true);
  await expect(page.locator("[data-flat]")).toBeVisible();
  await openPlay(page);
  await expect(page.locator("[data-flat]")).toBeVisible();
  await drag(page, "e2", "e4");
  await expect(page.locator('[data-square="e4"] [data-piece="wP"]')).toHaveCount(1, { timeout: 15_000 });
});

test("without 3D graphics the flat board takes over", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === "webgl2" ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  await openPlay(page);
  await expect(page.locator("[data-flat]")).toBeVisible();
});

test("the coach pops up after each move, stays closed when closed, and returns with the next move", async ({ page }) => {
  await openPlay(page);
  const coach = page.getByTestId("coach-dialog");
  await expect(coach).toBeHidden();
  await tap(page, "e2", "e4");
  await expect(coach.getByTestId("coach-verdict")).toBeVisible({ timeout: 15_000 });
  await expect(coach).toContainText("e4");
  // It must not lie over the board
  const [box, board] = [(await coach.boundingBox())!, (await page.getByTestId("game-board").boundingBox())!];
  expect(box.x).toBeGreaterThanOrEqual(board.x + board.width);
  await coach.getByRole("button", { name: "Close" }).click();
  await expect(coach).toBeHidden();
  await expect(page.getByTestId("turn-indicator")).toHaveText("your turn", { timeout: 15_000 });
  await expect(coach).toBeHidden();
  await tap(page, "a2", "a3");
  await expect(coach).toContainText("a3", { timeout: 15_000 });
});

test("clicking a move goes back to it with the coach's words, and one button returns", async ({ page }) => {
  await seedGame(page, ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"]);
  await expect(moves(page).locator("[data-verdict]")).toHaveCount(3, { timeout: 20_000 });
  await moves(page).getByText("Nf3").click();
  await expect(page.getByTestId("coach-dialog")).toContainText("Nf3");
  await expect(page.locator('[data-board="play"] [data-square="f1"] [data-piece="wB"]')).toHaveCount(1);
  await page.getByTestId("back-to-game").click();
  await expect(page.locator('[data-board="play"] [data-square="c4"] [data-piece="wB"]')).toHaveCount(1);
  await expect(page.getByTestId("turn-indicator")).toHaveText("your turn");
});

test("looking at opponents does not touch the game until a new one starts", async ({ page }) => {
  await seedGame(page, ["e4", "e5"]);
  await page.getByTestId("open-opponent").click();
  await page.getByTestId("persona-rex").click();
  await page.keyboard.press("Escape");
  await expect(moves(page)).toHaveText("1.e4e5");
  await expect(page.getByTestId("open-opponent")).toContainText("Stockfish");
});
