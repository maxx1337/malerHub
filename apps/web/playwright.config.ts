import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);
const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);
// Lokal vorinstalliertes Chromium nutzen, falls angegeben (sonst Playwright-Standard).
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    // Baustelle: Android
    { name: "android", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: `pnpm --filter @malerhub/db dev-server`,
      env: { PGLITE_PORT: String(dbPort), PGLITE_DATA_DIR: "../../.pgdata-e2e" },
      port: dbPort,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `pnpm build && pnpm exec next start --port ${port}`,
      env: {
        DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
        DATABASE_POOL_MAX: "1",
      },
      url: `http://127.0.0.1:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});
