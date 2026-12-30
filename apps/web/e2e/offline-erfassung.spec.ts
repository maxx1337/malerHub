import { currentPhone, expect, test } from "./fixtures";
import { openMore, signIn, waitForOfflineData } from "./helpers";

/**
 * Offline-Erfassung (ADR 0026), Android und iPhone (simuliert): einmal online „Meldungen“ öffnen, dann die App
 * ohne Netz neu starten, Meldung erfassen, wieder online → die Meldung kommt genau einmal an.
 * Abmelden löscht die Daten für die Erfassung ohne Netz. Nur erfundene Seed-Personen.
 */
test("Meldung nach Kaltstart ohne Netz erfassen, kommt online genau einmal an", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const context = await newContext({
    ...currentPhone(),
    baseURL: base,
  });
  const first = await context.newPage();
  await signIn(context, first, "aworker2@example.test", base);

  // 1. Online: Meldungen öffnen legt Person und Baustellen ab; der Service Worker hat die Seite.
  await first.goto("/meldungen");
  await expect(first.getByRole("heading", { name: "Neue Meldung", level: 1 })).toBeVisible();
  await waitForOfflineData(first);
  await first.close();

  // 2. Kaltstart ohne Netz: Start bei „/“ zeigt die Offline-Seite mit dem Weg zur Erfassung.
  await context.setOffline(true);
  const phone = await context.newPage();
  await phone.goto("/");
  await expect(phone.getByRole("heading", { name: "Keine Verbindung" })).toBeVisible();
  await phone.getByRole("link", { name: "Meldung erfassen" }).click();
  await expect(phone.getByRole("heading", { name: "Neue Meldung", level: 1 })).toBeVisible();
  await expect(phone.getByText("Wird gesendet als Wanda")).toBeVisible();
  await expect(phone.getByRole("link", { name: "Meine Meldungen", exact: true })).toBeVisible();

  const text = `Gerüst fehlt (offline ${Date.now()})`;
  await phone.getByRole("radio", { name: /Material fehlt/ }).check();
  await phone.getByLabel("Baustelle").selectOption({ label: "2026-041 – Treppenhaus streichen" });
  await phone.getByLabel("Was ist los?").fill(text);
  await phone.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(phone.getByText("sobald Netz da ist und die App offen ist")).toBeVisible();
  await expect(phone.getByText("1 Meldung wartet")).toBeVisible();
  // Ohne Netz nie als übertragen darstellen.
  await expect(phone.getByText("Noch nicht im Büro angekommen.")).toBeVisible();
  await expect(phone.getByText("Die Meldung ist angekommen")).toHaveCount(0);
  const waiting = phone.getByRole("list", { name: "Noch nicht im Büro angekommen" }).getByRole("listitem");
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText(text);
  await expect(waiting).toContainText("Auf dem Handy, wird gesendet");

  // Auch andere Seiten unter /meldungen zeigen ohne Netz die Erfassung.
  await phone.goto("/meldungen");
  await expect(phone.getByRole("heading", { name: "Neue Meldung", level: 1 })).toBeVisible();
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
  await expect(waiting).toHaveCount(0);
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
  // Erst nach der Hydrierung reagiert der Knopf (WebKit unter Windows klickt sonst ins Leere); wiederholen.
  await expect(async () => {
    if (!/\/anmelden$/.test(phone.url())) {
      await (await openMore(phone)).getByRole("button", { name: "Abmelden" }).click({ timeout: 2_000 });
    }
    await expect(phone).toHaveURL(/\/anmelden$/, { timeout: 3_000 });
  }).toPass({ timeout: 45_000 });
  await context.setOffline(true);
  await phone.goto("/meldungen/neu");
  await expect(phone.getByText("fehlen noch die Daten")).toBeVisible();
  await expect(phone.getByRole("button", { name: "Meldung abschicken" })).toHaveCount(0);
  await context.close();
});
