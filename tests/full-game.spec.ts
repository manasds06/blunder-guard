import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";
import { openPlay, tap } from "./helpers";
/**
 * A careless beginner taps through whole games, taking moves back, until the
 * game ends or time runs out. Any console error or stuck turn fails it.
 */
for (const [style, color, seed] of [["Stockfish","w",1],["Human-like","b",2],["Human-like","w",3]] as const)
test(`${style} ${color}`, async ({ page }) => {
  test.setTimeout(75_000); const errs: string[] = []; page.on("pageerror", e => errs.push(e.message)); page.on("console", m => m.type()==="error" && errs.push(m.text()));
  let s = seed; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  await openPlay(page);
  await page.getByTestId("tab-settings").click(); await page.getByTestId("blunder-check-toggle").uncheck();
  await page.getByTestId("tab-opponent").click(); await page.getByTestId("bot-style").getByText(style).click();
  if (color === "b") await page.getByTestId("player-color").getByText("Black").click();
  const t0 = Date.now(); let n = 0;
  while (Date.now() - t0 < 55_000) {
    const st = await page.getByTestId("game-status").textContent();
    if (/checkmate|draw|resigned|error/.test(st!)) { console.log(style,color,"ended:",st,"after",n); break; }
    if ((await page.getByTestId("turn-indicator").textContent()) !== "your turn") { await page.waitForTimeout(40); continue; }
    const sans = await page.getByTestId("move-list").evaluate(l => [...l.querySelectorAll("button")].map(b => b.textContent!));
    const c = new Chess(); sans.forEach(x => c.move(x)); if (c.turn() !== color) continue;
    if (n % 9 === 8 && rnd() < .7) { n++; await page.getByTestId("takeback").click(); continue; }
    const ms = c.moves({ verbose: true }); const m = ms.find(x => x.captured || x.promotion) && rnd() < .6 ? ms.filter(x => x.captured || x.promotion)[0]! : ms[Math.floor(rnd() * ms.length)]!;
    await tap(page, m.from, m.to); if (m.promotion) await page.getByTestId("promote-q").click(); n++;
    await expect.poll(async () => (await page.getByTestId("move-list").locator("button").count())).toBeGreaterThan(sans.length);
  }
  console.log(style, color, "moves", n, "errors", errs.slice(0,3), "feed", (await page.getByTestId("coach-feed").locator("li").count()));
  expect(errs).toEqual([]);
});
