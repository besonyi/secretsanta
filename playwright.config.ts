import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3210";
const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseName = databaseUrl ? new URL(databaseUrl).pathname : "";
if (!databaseUrl || !databaseName.endsWith("_test")) {
  throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL database whose name ends in _test.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  use: { ...devices["Desktop Chrome"], baseURL },
  webServer: {
    command: "npx next start --hostname 127.0.0.1",
    env: { APP_ORIGIN: baseURL, DATABASE_URL: databaseUrl, PORT: "3210" },
    url: `${baseURL}/api/health`,
    timeout: 30_000,
    reuseExistingServer: false,
  },
});
