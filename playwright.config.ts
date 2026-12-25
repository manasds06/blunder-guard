import { defineConfig, devices } from "@playwright/test";

// PW_PORT: test against another port (a dev server there is reused).
// PW_CHANNEL=chrome: use the installed Chrome instead of Playwright's own
// Chromium, so the suite runs without `npx playwright install`.
const port = Number(process.env.PW_PORT ?? 3000);
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: "./tests",
  timeout: 90_000,
  fullyParallel: true,
  workers: 3,
  retries: 1,
  use: {
    // Next 16 dev only allows the `localhost` origin by default; 127.0.0.1
    // gets its client JS blocked and the page never hydrates.
    baseURL: `http://localhost:${port}`,
    trace: "on-first-retry",
    // Without these a stuck click or page load waits for the whole test timeout
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },
  webServer: {
    command: `npm run dev -- -p ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel } }],
});
