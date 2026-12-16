import { devices, test } from "@playwright/test";

/** Simulierte Handys je Playwright-Projekt: Baustelle Android, Geschäftsführung iPhone. */
export const PHONES = {
  android: devices["Pixel 7"],
  iphone: devices["iPhone 15"],
};

/** Projekt mit Chrome im Android-Emulator (nur nachts in der CI, `E2E_ANDROID_EMULATOR=1`). */
export const EMULATOR_PROJECT = "android-emulator";

/** Geheimnis der Anmeldeschicht im E2E-Webserver (erfunden, niemals in Produktion verwenden). */
export const E2E_AUTH_SECRET = "e2e-secret-nur-fuer-tests-0123456789abcdef";

/** Geräte-Einstellungen des laufenden Projekts für zusätzliche Browser-Kontexte im Test. */
export function currentPhone() {
  return test.info().project.name === "iphone" ? PHONES.iphone : PHONES.android;
}
