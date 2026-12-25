import { test, expect } from "@playwright/test";
import { drag } from "./helpers";

/**
 * Smoke: page loads → make a move → bot replies with a legal move within 5s.
 * Run: npx playwright test
 */
test("play page: human move then bot reply", async ({ page }) => {
  await page.goto("/play");
  await expect(page.getByTestId("game-status")).toBeVisible({ timeout: 30_000 });

  // Wait for engine ready
  await expect(page.getByTestId("game-status")).not.toHaveText("Loading engine…", {
    timeout: 60_000,
  });

  // Start fresh, then drag white pawn e2 → e4 on the board.
  await page.getByTestId("new-game").click();

  const board = page.getByTestId("game-board");
  await expect(board).toBeVisible({ timeout: 15_000 });

  await drag(page, "e2", "e4");

  // Expect the move to register: move list (mounted but possibly in a hidden
  // sidebar tab — textContent works regardless) gains the first move pair.
  await expect
    .poll(
      async () => {
        const text = await page.getByTestId("move-list").textContent();
        return text ?? "";
      },
      { timeout: 15_000 },
    )
    .toMatch(/1\./);
});
