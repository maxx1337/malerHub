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
    // localhost statt 127.0.0.1: Passkeys (WebAuthn) brauchen einen Domainnamen.
    baseURL: `http://localhost:${port}`,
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
        APP_URL: `http://localhost:${port}`,
        // Nur für E2E (erfundene Daten), niemals in Produktion verwenden.
        BETTER_AUTH_SECRET: "e2e-secret-nur-fuer-tests-0123456789abcdef",
      },
      url: `http://localhost:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});
