import { devices, expect, type NewContext, type Page, test } from "./fixtures";
import { openMore, signInWithInvite } from "./helpers";

/**
 * Kompletter Ablauf der Führerscheinkontrolle auf dem Android-Viewport:
 * Büro trägt Fahrer ein → Fahrer fotografiert (Kamera, ohne Netz, Outbox) → Büro prüft →
 * Fotos sind gelöscht → PDF-Nachweis. Dazu (Issue #88): eigener Stand des Büros oben, Grund am Namen,
 * Prüfansicht mit Umschalter (Handy) und Fahrerliste (Rechner), neue Fotos nur für eine Seite anfordern.
 * Nur erfundene Seed-Personen.
 */
async function newPhone(newContext: NewContext, baseURL: string, email: string): Promise<Page> {
  const context = await newContext({ ...devices["Pixel 7"], baseURL });
  await context.grantPermissions(["camera"]);
  const page = await context.newPage();
  await signInWithInvite(context, page, email, baseURL);
  return page;
}

async function takePhoto(page: Page, side: "Vorderseite" | "Rückseite") {
  await expect(page.getByRole("heading", { name: `${side} fotografieren` })).toBeVisible();
  await page.getByRole("button", { name: "Kamera öffnen" }).click();
  await page.getByRole("button", { name: "Foto aufnehmen" }).click();
  await page.getByRole("button", { name: `${side} verwenden` }).click();
}

test("Führerscheinkontrolle: eintragen, fotografieren (auch offline), prüfen, Fotos gelöscht, Nachweis", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";

  // 1. Büro trägt eine Person als Fahrer ein.
  const office = await newPhone(newContext, base, "aoffice@example.test");
  await (await openMore(office)).getByRole("link", { name: "Führerscheinkontrolle" }).click();
  // Büro sieht sofort die Fahrerliste (noch leer) und den Weg zum Eintragen.
  await expect(office.getByRole("heading", { name: "Fahrer", exact: true })).toBeVisible();
  await office.getByRole("link", { name: "Fahrer eintragen und Einstellungen" }).click();
  await office.getByRole("button", { name: "Fahrer eintragen" }).click();
  await office.getByLabel("Person").selectOption({ label: "Willi Werker" });
  await office.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(office.getByText("Gespeichert. Die Person bekommt die Aufgabe in der App.")).toBeVisible();

  // Das Büro fährt selbst: eigener Stand steht oben, ohne Scrollen sichtbar (Issue #88).
  await office.getByLabel("Person").selectOption({ label: "Bea Büro" });
  await office.getByRole("button", { name: "Speichern", exact: true }).click();
  await office.getByRole("button", { name: "Schließen" }).click();
  await expect(office.getByRole("listitem").filter({ hasText: "Bea Büro" })).toBeVisible();
  await office.goto("/fuehrerschein");
  const mine = office.getByRole("region", { name: "Mein Führerschein", exact: true });
  await expect(mine).toContainText("Offen");
  await expect(mine).toBeInViewport();
  await mine.getByRole("link", { name: "Jetzt fotografieren" }).click();
  await expect(office.getByRole("heading", { name: "Mein Führerschein fotografieren" })).toBeInViewport();

  // 2. Fahrer fotografiert Vorder- und Rückseite – die Rückseite ohne Netz.
  const worker = await newPhone(newContext, base, "aworker1@example.test");
  await (await openMore(worker)).getByRole("link", { name: "Führerscheinkontrolle" }).click();
  await expect(worker.locator('input[type="file"]')).toHaveCount(0); // keine Galerie
  await takePhoto(worker, "Vorderseite");
  await expect(worker.getByRole("listitem").filter({ hasText: "Vorderseite" })).toContainText("angekommen");

  await worker.context().setOffline(true);
  await takePhoto(worker, "Rückseite");
  await expect(worker.getByRole("listitem").filter({ hasText: "Rückseite" })).toContainText("wird gesendet");
  await expect(worker.getByText("Beide Fotos sind aufgenommen.")).toBeVisible();
  await worker.context().setOffline(false);
  await worker.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(worker.getByText("Danke! Ihre Fotos sind angekommen.")).toBeVisible({ timeout: 30_000 });

  // Worker sieht keine Übersicht und keinen Nachweis.
  expect((await worker.request.get("/fuehrerschein/nachweis")).status()).toBe(403);

  // 3. Büro prüft: Fotos über kurzlebige signierte URLs.
  // Alte Adresse der Übersicht (Lesezeichen) führt zur Liste.
  await office.goto("/fuehrerschein/uebersicht");
  await expect(office).toHaveURL(/\/fuehrerschein$/);
  const row = office.getByRole("listitem").filter({ hasText: "Willi Werker" });
  await expect(row).toContainText("Eingereicht");

  // Am Rechner: Tabelle mit benannter Aktionsspalte, Namen als einzeiliger Zeilenkopf (Issue #71).
  await office.setViewportSize({ width: 1440, height: 900 });
  const table = office.getByRole("table", { name: "Fahrer (Tabelle)" });
  await expect(table.getByRole("columnheader", { name: "Aktion" })).toBeVisible();
  const name = table.getByRole("rowheader", { name: "Willi Werker" });
  await expect(name).toBeVisible();
  const lines = await name.evaluate((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    return range.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(cell).lineHeight);
  });
  expect(lines).toBeLessThan(1.5);
  await office.setViewportSize(devices["Pixel 7"].viewport);

  await row.getByRole("link", { name: "Fotos prüfen" }).click();
  // Handy: Umschalter Vorder-/Rückseite, immer ein Foto groß.
  const front = office.getByRole("img", { name: "Führerschein Vorderseite" });
  const back = office.getByRole("img", { name: "Führerschein Rückseite" });
  await expect(front).toBeVisible();
  await expect(back).toBeHidden();
  await expect.poll(() => front.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const photoUrl = (await front.getAttribute("src")) ?? "";
  expect(photoUrl).toMatch(/^\/api\/fuehrerschein\/fotos\/[0-9a-f-]{36}\?exp=\d+&sig=/);
  expect((await office.request.get(photoUrl)).status()).toBe(200);
  // ohne Signatur bzw. für andere Personen: kein Zugriff
  expect((await office.request.get(photoUrl.split("?")[0] ?? "")).status()).toBe(403);
  expect((await worker.request.get(photoUrl)).status()).toBe(403);
  await office.getByRole("button", { name: "Rückseite", exact: true }).click();
  await expect(back).toBeVisible();
  await expect(front).toBeHidden();
  await office.getByRole("button", { name: "Rückseite vergrößern" }).click();
  await expect(office.getByRole("button", { name: "Rückseite verkleinern" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Rechner und Tablet quer: links die Fahrerliste mit Auswahl, rechts beide Fotos nebeneinander.
  await office.setViewportSize({ width: 1440, height: 900 });
  const drivers = office.getByRole("navigation", { name: "Fahrer mit Handlungsbedarf" });
  await expect(drivers.getByRole("link", { name: /Willi Werker/ })).toHaveAttribute("aria-current", "true");
  await expect(front).toBeVisible();
  await expect(back).toBeVisible();
  const [frontBox, backBox] = [await front.boundingBox(), await back.boundingBox()];
  expect(Math.abs((frontBox?.y ?? 0) - (backBox?.y ?? 1000))).toBeLessThan(5);
  expect(backBox?.x ?? 0).toBeGreaterThan(frontBox?.x ?? 0);
  await office.setViewportSize(devices["Pixel 7"].viewport);

  // Rückseite unleserlich: nur sie neu anfordern, mit Nachricht an die Person.
  await office.getByRole("button", { name: "Neue Fotos anfordern" }).click();
  const dialog = office.getByRole("dialog", { name: "Neue Fotos anfordern" });
  const message = dialog.getByLabel("Nachricht an Willi Werker");
  await message.fill("Rückseite unscharf, Klassen und Daten lesbar?");
  // Ohne gewählte Seite: Fehler, die getippte Nachricht bleibt stehen.
  await dialog.getByRole("button", { name: "Anfrage senden" }).click();
  await expect(dialog.getByRole("alert")).toContainText("welche Seite");
  await expect(message).toHaveValue("Rückseite unscharf, Klassen und Daten lesbar?");
  await dialog.getByRole("checkbox", { name: "Rückseite" }).check();
  await dialog.getByRole("button", { name: "Anfrage senden" }).click();
  await expect(office.getByText("Neue Fotos angefordert.")).toBeVisible();
  await expect(row).toContainText("Abgelehnt");

  // Fahrer sieht den Grund und fotografiert nur die Rückseite neu.
  await worker.reload();
  await expect(worker.getByText("Rückseite unscharf, Klassen und Daten lesbar?")).toBeVisible();
  await expect(worker.getByRole("listitem").filter({ hasText: "Vorderseite" })).toContainText("angekommen");
  await takePhoto(worker, "Rückseite");
  await expect(worker.getByText("Danke! Ihre Fotos sind angekommen.")).toBeVisible({ timeout: 30_000 });

  // Büro prüft erneut: Bestätigen erst, wenn alle nötigen Klassen abgehakt sind.
  await office.reload();
  await row.getByRole("link", { name: "Fotos prüfen" }).click();
  await expect(front).toBeVisible();
  const confirm = office.getByRole("button", { name: "Prüfung bestätigen" });
  await office.getByRole("checkbox", { name: "B", exact: true }).uncheck();
  await expect(confirm).toBeDisabled();
  await expect(office.getByText("Zum Bestätigen bitte abhaken: B.")).toBeVisible();
  await office.getByRole("checkbox", { name: "B", exact: true }).check();
  await office.getByLabel("Gültig bis").fill("2034-05-31");
  await confirm.click();
  await expect(office.getByText("Geprüft. Die Fotos wurden gelöscht.")).toBeVisible();
  await expect(row).toContainText("Geprüft");

  // Später braucht Willi auch BE: der Grund steht direkt am Namen, obwohl geprüft.
  await office.goto("/fuehrerschein/fahrer");
  await office.getByRole("button", { name: "Aktionen für Willi Werker" }).click();
  await office.getByRole("button", { name: "Klassen ändern" }).click();
  await expect(office.getByLabel("Person")).toHaveValue(/.+/);
  await expect(office.getByRole("checkbox", { name: "B", exact: true })).toBeChecked();
  await office.getByRole("checkbox", { name: "BE", exact: true }).check();
  await office.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(office.getByText("Gespeichert. Die Person bekommt die Aufgabe in der App.")).toBeVisible();
  await office.goto("/fuehrerschein");
  await expect(row).toContainText("Klasse BE fehlt");
  // Die Plakette nennt das Problem und ist nicht grün wie „alles in Ordnung“.
  await expect(row.locator("span.bg-state-wait-subtle")).toHaveText("Klasse fehlt");

  // 4. Fotos sind gelöscht: dieselbe (noch gültige) URL liefert nichts mehr.
  expect((await office.request.get(photoUrl)).status()).toBe(404);

  // 5. PDF-Nachweis
  const pdf = await office.request.get("/fuehrerschein/nachweis");
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // 6. Fahrer: erledigt
  await worker.reload();
  await expect(worker.getByText("Alles erledigt.")).toBeVisible();

  // 7. Büro wieder austragen: kein eigener Stand mehr oben.
  await office.goto("/fuehrerschein/fahrer");
  const bea = office.getByRole("listitem").filter({ hasText: "Bea Büro" });
  await bea.getByRole("button", { name: "Aktionen für Bea Büro" }).click();
  await office.getByRole("button", { name: "Darf nicht mehr fahren" }).click();
  await office.getByRole("dialog").getByRole("button", { name: "Ja, austragen" }).click();
  // Erst weiter, wenn das Austragen durch ist: ein Seitenwechsel davor kann die Aktion abbrechen.
  await expect(bea).toHaveCount(0);
  // Einstellungen stehen in einem eigenen Reiter.
  await office.getByRole("link", { name: "Einstellungen", exact: true }).click();
  await expect(office.getByRole("button", { name: "Einstellungen speichern" })).toBeVisible();
  await office.goto("/fuehrerschein");
  await expect(office.getByRole("heading", { name: "Fahrer", exact: true })).toBeVisible();
  await expect(office.getByRole("region", { name: "Mein Führerschein", exact: true })).toHaveCount(0);
});
