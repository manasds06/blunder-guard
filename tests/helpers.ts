import { expect, type Page } from "@playwright/test";

/** Put a game in progress into storage, then open /play so the app resumes it. */
export async function seedGame(page: Page, history: string[], extra: Record<string, unknown> = {}) {
  await openPlay(page); // creates the database
  await page.evaluate(
    async (row) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const q = indexedDB.open("blunder-guard");
        q.onsuccess = () => ok(q.result);
        q.onerror = () => no(q.error);
      });
      await new Promise<void>((ok, no) => {
        const t = db.transaction("games", "readwrite");
        t.objectStore("games").put(row);
        t.oncomplete = () => ok();
        t.onerror = () => no(t.error);
      });
      db.close();
    },
    {
      id: "current", fen: "", pgn: "", history, playerColor: "w", botElo: 800,
      hintsUsed: 0, updatedAt: Date.now(), ...extra,
    },
  );
  await openPlay(page);
}

export async function openPlay(page: Page) {
  await page.goto("/play");
  await expect(page.getByTestId("game-status")).not.toHaveText(/loading/, { timeout: 30_000 });
}

export async function drag(page: Page, from: string, to: string) {
  const at = async (sq: string) => {
    const b = (await page.locator(`[data-square="${sq}"]`).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  const [a, b] = [await at(from), await at(to)];
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(...b, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(100); // dnd-kit ignores clicks for 50 ms after a drop
}

export async function tap(page: Page, ...squares: string[]) {
  for (const sq of squares) await page.locator(`[data-square="${sq}"]`).click();
}

export const moves = (page: Page) => page.getByTestId("move-list");

/** Open the opponent pop-up by clicking the opponent's name, choose, and start. */
export async function newOpponent(page: Page, choice: { bot?: string; elo?: string; color?: "White" | "Black" }) {
  await page.getByTestId("open-opponent").click();
  if (choice.bot) await page.getByTestId(choice.bot).click();
  if (choice.elo) await page.getByTestId("bot-elo").selectOption(choice.elo);
  if (choice.color) await page.getByTestId("player-color").getByText(choice.color).click();
  await page.getByTestId("start-game").click();
}

export async function setting(page: Page, id: string, on: boolean) {
  await page.getByTestId("open-settings").click();
  await page.getByTestId(id).setChecked(on);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId(id)).toBeHidden();
}
