import { test, expect, type Page } from "@playwright/test";
import { drag, moves, openPlay, seedGame, tap } from "./helpers";

async function strongBot(page: Page) {
  // 2000 Elo thinks for 800 ms, long enough to interrupt
  await page.getByTestId("tab-opponent").click();
  await page.getByTestId("bot-elo").selectOption("2000");
}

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
  await page.getByTestId("player-color").getByText("Black").click();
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
  await page.getByTestId("tab-opponent").click();
  await page.getByTestId("bot-style").getByText("Human-like").click();
  await drag(page, "e2", "e4");
  await expect(moves(page)).toHaveText(/1\.e4\S+/, { timeout: 15_000 });
  await openPlay(page);
  await expect(page.getByText("Human-like bot")).toBeVisible();
  await page.getByTestId("tab-opponent").click();
  await page.getByTestId("persona-rex").click();
  await page.waitForTimeout(300);
  await openPlay(page);
  await expect(page.getByText("800 elo · aggressive")).toBeVisible();
});

test("the coach forgets moves that were taken back", async ({ page }) => {
  await seedGame(page, ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"]);
  const feed = page.getByTestId("coach-feed");
  await expect(feed).toContainText("Bc4", { timeout: 20_000 });
  await page.getByTestId("takeback").click();
  await page.getByTestId("takeback").click();
  await expect(moves(page)).toHaveText("1.e4e5");
  await expect(feed).not.toContainText("Nf3");
  await tap(page, "d2", "d4");
  await expect(feed).toContainText("d4", { timeout: 20_000 });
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
  await expect(page.getByTestId("turn-heat")).toContainText("It’s hot in here");
  await expect(page.locator(".heat-board")).toHaveAttribute("data-hot", "true");
  const barHeight = () => page.getByTestId("risk-alert").evaluate((e) => e.parentElement!.parentElement!.offsetHeight);
  const withAlert = await barHeight();
  await page.getByTestId("tab-settings").click();
  await page.getByTestId("blunder-check-toggle").uncheck();
  // The next turn stays quiet, even though this model calls everything risky
  await tap(page, "d2", "d3");
  await expect(moves(page)).toContainText(/4\.d3\S+/, { timeout: 15_000 });
  await page.waitForTimeout(1000);
  await expect(alert).toBeEmpty();
  expect(await barHeight()).toBe(withAlert); // showing the alert must not move the board
  // Taking the move back returns to the risky position
  await page.getByTestId("takeback").click();
  await expect(alert).toContainText("Tricky position");
  await page.getByTestId("risk-alerts-toggle").uncheck();
  await expect(alert).toBeEmpty();
  await openPlay(page);
  await expect(page.getByTestId("turn-indicator")).toHaveText("your turn");
  await page.waitForTimeout(1000);
  await expect(alert).toBeEmpty();
});

test("a safe position shows no alert, and neither does the opening", async ({ page }) => {
  await stubRisk(page, -5);
  await seedGame(page, QUIET_GAME);
  await expect(page.getByTestId("turn-heat")).toContainText("Cool and calm");
  await expect(page.getByTestId("risk-alert")).toBeEmpty();
  await expect(page.locator(".heat-board")).not.toHaveAttribute("data-hot");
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

/** How many different colors the heat picture has */
const colors = (page: Page) =>
  page.locator(".heat-board canvas").evaluate((c: HTMLCanvasElement) => {
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    return new Set(new Uint32Array(data.buffer)).size;
  });

test("the board shows heat, and it can be turned off for good", async ({ page }) => {
  await seedGame(page, ["e4", "e5", "Nf3", "Nf6", "Nxe5", "d6"]);
  await expect.poll(() => colors(page)).toBeGreaterThan(4);
  await page.getByTestId("tab-settings").click();
  await page.getByTestId("heat-toggle").uncheck();
  await expect.poll(() => colors(page)).toBeLessThan(3);
  await openPlay(page);
  await expect.poll(() => colors(page)).toBeLessThan(3);
});
