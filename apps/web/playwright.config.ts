import { defineConfig, type Project } from "@playwright/test";
import { generateVAPIDKeys } from "web-push";
import { DEV_DATA_ENCRYPTION_KEY } from "../../packages/shared/src/photo-crypto";
import { E2E_AUTH_SECRET, EMULATOR_PROJECT, PHONES } from "./e2e/phones";

const port = Number(process.env.E2E_PORT ?? 3100);
const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);
// Lokal vorinstalliertes Chromium nutzen, falls angegeben (sonst Playwright-Standard).
// Wegwerf-Schlüssel nur für E2E (pro Lauf neu erzeugt).
const vapid = generateVAPIDKeys();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const emulatorSpec = /android-emulator\.spec\.ts$/;

const projects: Project[] = [
  // Baustelle: Android
  // channel "chromium": voller Browser im neuen Headless-Modus (die Headless-Shell kennt keine
  // Benachrichtigungen und meldet sie immer als blockiert).
  {
    name: "android",
    testIgnore: emulatorSpec,
    use: {
      ...PHONES.android,
      channel: "chromium",
      launchOptions: {
        ...(executablePath ? { executablePath } : {}),
        // Simulierte Kamera (Testbild) für Kamera-Tests, ohne Rückfrage.
        args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
      },
    },
  },
  // Geschäftsführung: iPhone (WebKit). Ohne virtuelle Passkeys und Kamera (gibt es nur in Chromium):
  // Anmeldung über eine Test-Sitzung (e2e/helpers.ts), Kamera-Tests (@kamera) nur auf Android.
  {
    name: "iphone",
    testMatch: /(smoke|meldungen|aushang-bilder|offline-erfassung|pwa)\.spec\.ts$/,
    grepInvert: /@kamera/,
    use: { ...PHONES.iphone },
  },
];

// Chrome im Android-Emulator (Workflow android-emulator.yml), erreichbar über `adb reverse`.
if (process.env.E2E_ANDROID_EMULATOR === "1") {
  projects.push({ name: EMULATOR_PROJECT, testMatch: emulatorSpec, timeout: 300_000 });
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    // localhost statt 127.0.0.1: Passkeys (WebAuthn) brauchen einen Domainnamen.
    baseURL: `http://localhost:${port}`,
  },
  projects,
  webServer: [
    {
      command: `pnpm --filter @malerhub/db dev-server`,
      // Im Speicher: jeder Lauf beginnt mit leerer, frisch migrierter und geseedeter DB (keine Altdaten).
      env: { PGLITE_PORT: String(dbPort), PGLITE_DATA_DIR: "memory://" },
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
        OPERATOR_URL: `http://provider.localhost:${port}`,
        // Nur für E2E (erfundene Daten), niemals in Produktion verwenden.
        BETTER_AUTH_SECRET: E2E_AUTH_SECRET,
        DATA_ENCRYPTION_KEY: DEV_DATA_ENCRYPTION_KEY,
        VAPID_PUBLIC_KEY: vapid.publicKey,
        VAPID_PRIVATE_KEY: vapid.privateKey,
        VAPID_SUBJECT: "mailto:e2e@example.test",
        // Spracheingabe an, Dienst absichtlich unerreichbar (spracheingabe.spec.ts).
        TRANSCRIPTION_API_KEY: "e2e-kein-echter-schluessel",
        TRANSCRIPTION_URL: "http://127.0.0.1:9/v1/audio/transcriptions",
      },
      url: `http://localhost:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});
