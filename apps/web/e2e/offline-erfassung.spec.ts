import { devices, expect, test } from "@playwright/test";
import { signInWithInvite } from "./helpers";

/**
 * Offline-Erfassung (ADR 0026), Android-Viewport: einmal online „Meldungen“ öffnen, dann die App
 * ohne Netz neu starten, Meldung erfassen, wieder online → die Meldung kommt genau einmal an.
 * Abmelden löscht die Daten für die Erfassung ohne Netz. Nur erfundene Seed-Personen.
 */
test("Meldung nach Kaltstart ohne Netz erfassen, kommt online genau einmal an", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const context = await browser.newContext({
    ...devices["Pixel 7"],
    baseURL: base,
    extraHTTPHeaders: { "x-forwarded-for": "192.0.2.30" },
  });
  const first = await context.newPage();
  await signInWithInvite(context, first, "aworker2@example.test", base);

  // 1. Online: Meldungen öffnen legt Person und Baustellen ab; der Service Worker hat die Seite.
  await first.goto("/meldungen");
  await expect(first.getByRole("heading", { name: "Meldungen", exact: true })).toBeVisible();
  await first.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => first.evaluate(async () => Boolean(await caches.match("/meldungen/neu"))), {
      timeout: 30_000,
    })
    .toBe(true);
  await expect
    .poll(() =>
      first.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const req = indexedDB.open("malerhub-offline");
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains("snapshots")) return resolve(false);
              const get = db.transaction("snapshots").objectStore("snapshots").get("reports");
              get.onsuccess = () => resolve(get.result !== undefined);
              get.onerror = () => resolve(false);
            };
            req.onerror = () => resolve(false);
          }),
      ),
    )
    .toBe(true);
  await first.close();

  // 2. Kaltstart ohne Netz: Start bei „/“ zeigt die Offline-Seite mit dem Weg zur Erfassung.
  await context.setOffline(true);
  const phone = await context.newPage();
  await phone.goto("/");
  await expect(phone.getByRole("heading", { name: "Keine Verbindung" })).toBeVisible();
  await phone.getByRole("link", { name: "Meldung erfassen" }).click();
  await expect(phone.getByRole("heading", { name: "Meldung erfassen" })).toBeVisible();
  await expect(phone.getByText("Wird gesendet als Wanda")).toBeVisible();

  const text = `Gerüst fehlt (offline ${Date.now()})`;
  await phone.getByRole("radio", { name: /Material fehlt/ }).check();
  await phone.getByLabel("Baustelle").selectOption({ label: "2026-041 – Treppenhaus streichen" });
  await phone.getByLabel("Was ist los?").fill(text);
  await phone.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(phone.getByText("sobald Netz da ist und die App offen ist")).toBeVisible();
  await expect(phone.getByText("1 Meldung wartet")).toBeVisible();

  // Auch andere Seiten unter /meldungen zeigen ohne Netz die Erfassung.
  await phone.goto("/meldungen");
  await expect(phone.getByRole("heading", { name: "Meldung erfassen" })).toBeVisible();
  await expect(phone.getByText("1 Meldung wartet")).toBeVisible();

  // 3. Wieder online, aber Sitzung abgelaufen: nichts senden, um Anmeldung bitten.
  const cookies = await context.cookies();
  await context.clearCookies();
  await context.setOffline(false);
  await phone.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(
    phone.getByText("Bitte anmelden, damit wartende Fotos und Meldungen gesendet werden"),
  ).toBeVisible();
  await expect(phone.getByText("1 Meldung wartet")).toBeVisible();

  // Wieder angemeldet: genau einmal gesendet.
  await context.addCookies(cookies);
  await phone.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(phone.getByText("1 Meldung wartet")).toHaveCount(0, { timeout: 30_000 });
  await phone.goto("/meldungen");
  const mine = phone
    .getByRole("list", { name: "Meine Meldungen" })
    .getByRole("listitem")
    .filter({ hasText: text });
  await expect(mine).toHaveCount(1);
  await expect(mine).toContainText("Baustelle 2026-041");
  await phone.reload();
  await expect(mine).toHaveCount(1);

  // 4. Abmelden löscht die Daten: ohne Netz nur noch der Hinweis, kein Formular.
  await phone.goto("/");
  await phone.getByRole("button", { name: "Abmelden" }).click();
  await expect(phone).toHaveURL(/\/anmelden$/);
  await context.setOffline(true);
  await phone.goto("/meldungen/neu");
  await expect(phone.getByText("fehlen noch die Daten")).toBeVisible();
  await expect(phone.getByRole("button", { name: "Meldung abschicken" })).toHaveCount(0);
  await context.close();
});
