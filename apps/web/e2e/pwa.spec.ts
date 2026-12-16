import { expect, test } from "@playwright/test";
import { signInWithInvite } from "./helpers";

test("Manifest, Icons und Service Worker werden ausgeliefert", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const json = await manifest.json();
  expect(json).toMatchObject({ name: "MalerHub", lang: "de", display: "standalone", start_url: "/" });
  for (const icon of json.icons as { src: string }[]) {
    expect((await request.get(icon.src)).status()).toBe(200);
  }
  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(sw.headers()["cache-control"]).toContain("no-cache");
});

test("ohne Netz zeigt die App die Offline-Seite und einen Hinweis", async ({ page, context }) => {
  await page.goto("/anmelden");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await context.setOffline(true);
  await expect(page.getByRole("status").filter({ hasText: "Keine Verbindung" })).toBeVisible();
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: "Keine Verbindung" })).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("link", { name: "Erneut versuchen" }).click();
  await expect(page).toHaveURL(/\/anmelden$/);
});

// Simulierte Kamera und Benachrichtigungen nur in Chromium (Projekt android).
test("Dieses Handy: Kamera prüfen und Benachrichtigungen anbieten", { tag: "@kamera" }, async ({
  page,
  context,
  baseURL,
}) => {
  // Headless-Chromium meldet Benachrichtigungen sonst als „blockiert“ (wie nach Ablehnen).
  await context.grantPermissions(["camera", "notifications"]);
  await signInWithInvite(context, page, "aworker2@example.test", baseURL ?? "");
  await page.getByRole("link", { name: /Dieses Handy/ }).click();
  await expect(page.getByRole("heading", { name: "Dieses Handy" })).toBeVisible();

  // Kamera: simuliertes Testbild (playwright.config.ts), keine Galerie-Auswahl.
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Kamera öffnen" }).click();
  await page.getByRole("button", { name: "Foto aufnehmen" }).click();
  await expect(page.getByRole("img", { name: "Aufgenommenes Foto" })).toBeVisible();
  await page.getByRole("button", { name: "Fertig" }).click();
  await expect(page.getByText("Die Kamera funktioniert.")).toBeVisible();

  // Push: Erlaubnis wird erst nach Tipp abgefragt – hier nur das Angebot prüfen.
  await expect(page.getByRole("button", { name: "Benachrichtigungen einschalten" })).toBeVisible();
  await expect(page.getByText("Alle Fotos sind hochgeladen.")).toBeVisible();
});
