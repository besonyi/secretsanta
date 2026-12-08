import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a production build (`next build` + `next start`) on port 3100,
 * backed by the dedicated E2E database (`E2E_DATABASE_URL`). The global setup wipes that
 * database's `public` schema and applies the migrations, so never point it at real data.
 *
 * Browsers: `npm run test:e2e` needs Playwright's Chromium (`npx playwright install chromium`).
 * Without system browser libraries, run `tests/e2e/run-in-docker.sh` instead.
 */
const PORT = 3100;
const ORIGIN = `http://localhost:${PORT}`;
const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  outputDir: "test-results",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 2,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: ORIGIN,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "en-US",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "phone",
      // Pixel 7 profile (touch, mobile UA, DPR) narrowed to the 360 px target width.
      use: { ...devices["Pixel 7"], viewport: { width: 360, height: 800 } },
    },
  ],
  webServer: {
    command: "npm run build && npm run start",
    url: `${ORIGIN}/api/health`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI && process.env.E2E_REUSE_SERVER === "1",
    stdout: "pipe",
    stderr: "pipe",
    env: {
      PORT: String(PORT),
      DATABASE_URL: E2E_DATABASE_URL,
      APP_ORIGIN: ORIGIN,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
