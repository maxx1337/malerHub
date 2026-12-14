import { defineConfig, devices } from "@playwright/test";
import { generateVAPIDKeys } from "web-push";

const port = Number(process.env.E2E_PORT ?? 3100);
const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);
// Lokal vorinstalliertes Chromium nutzen, falls angegeben (sonst Playwright-Standard).
// Wegwerf-Schlüssel nur für E2E (pro Lauf neu erzeugt).
const vapid = generateVAPIDKeys();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    // localhost statt 127.0.0.1: Passkeys (WebAuthn) brauchen einen Domainnamen.
    baseURL: `http://localhost:${port}`,
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      // Simulierte Kamera (Testbild) für Kamera-Tests, ohne Rückfrage.
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
  },
  projects: [
    // Baustelle: Android
    // channel "chromium": voller Browser im neuen Headless-Modus (die Headless-Shell kennt keine
    // Benachrichtigungen und meldet sie immer als blockiert).
    { name: "android", use: { ...devices["Pixel 7"], channel: "chromium" } },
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
        OPERATOR_URL: `http://betreiber.localhost:${port}`,
        // Nur für E2E (erfundene Daten), niemals in Produktion verwenden.
        BETTER_AUTH_SECRET: "e2e-secret-nur-fuer-tests-0123456789abcdef",
        VAPID_PUBLIC_KEY: vapid.publicKey,
        VAPID_PRIVATE_KEY: vapid.privateKey,
        VAPID_SUBJECT: "mailto:e2e@example.test",
      },
      url: `http://localhost:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});
