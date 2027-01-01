import sharp from "sharp";
import { currentPhone, expect, type NewContext, type Page, test } from "./fixtures";
import { hydrated, openReport, reportDetail, signIn } from "./helpers";

/**
 * Meldungen auf Android und iPhone (simuliert): Baustelle meldet mit Foto und ohne Netz (Outbox) →
 * Büro sieht die Meldung mit Foto (signierte URL) und erledigt sie. Fotos nur auf Android (simulierte
 * Kamera gibt es nur in Chromium), ohne Foto auf beiden. Nur erfundene Seed-Personen.
 */
async function newPhone(newContext: NewContext, baseURL: string, email: string): Promise<Page> {
  const context = await newContext({
    ...currentPhone(),
    baseURL,
  });
  if (context.browser()?.browserType().name() === "chromium") await context.grantPermissions(["camera"]);
  const page = await context.newPage();
  await signIn(context, page, email, baseURL);
  return page;
}

test("Meldungen: Baustelle meldet (mit Foto, auch offline), Büro sieht und erledigt", {
  tag: "@kamera",
}, async ({ newContext, baseURL }) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";

  // 1. Baustelle meldet einen Mangel mit Foto zur Baustelle.
  const worker = await newPhone(newContext, base, "aworker2@example.test");
  await worker
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("link", { name: "Meldungen" })
    .click();
  // Baustelle landet im Formular, nicht in der Büro-Liste.
  await expect(worker).toHaveURL(/\/meldungen$/);
  // Nur aktive Baustellen zur Auswahl.
  const site = worker.getByLabel("Baustelle");
  await expect(site.locator("option", { hasText: "Büroräume tapezieren" })).toHaveCount(0);
  await worker.getByRole("radio", { name: /Mangel/ }).check();
  await site.selectOption({ label: "2026-041 – Treppenhaus streichen" });
  await worker.getByLabel("Was ist los?").fill("Wand im 2. OG ist noch feucht");
  await worker.getByRole("button", { name: "Foto hinzufügen" }).click();
  await worker.getByRole("button", { name: "Kamera öffnen" }).click();
  await worker.getByRole("button", { name: "Foto aufnehmen" }).click();
  await worker.getByRole("button", { name: "Foto verwenden" }).click();
  // exact: nur die Vorschau im Formular, nicht die Bilder früherer Meldungen („Foto zur Meldung: …“).
  await expect(worker.getByRole("img", { name: "Foto zur Meldung", exact: true })).toBeVisible();
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  const mine = worker.getByRole("list", { name: "Meine Meldungen" });
  await expect(mine.getByRole("listitem").filter({ hasText: "Wand im 2. OG" })).toContainText(
    "Baustelle 2026-041",
    { timeout: 30_000 },
  );

  // 2. Ohne Netz: Meldung wartet auf dem Handy und kommt später an.
  await worker.context().setOffline(true);
  await worker.getByRole("radio", { name: /Material fehlt/ }).check();
  await worker.getByLabel("Was ist los?").fill("Abdeckvlies fehlt");
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(worker.getByText("1 Meldung wartet")).toBeVisible();
  await worker.context().setOffline(false);
  await worker.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(mine.getByRole("listitem").filter({ hasText: "Abdeckvlies fehlt" })).toContainText(
    "Ohne Baustelle",
    { timeout: 30_000 },
  );
  // Büro-Liste: für die Baustelle nur der Hinweis, keine Meldungen anderer.
  await worker.goto("/meldungen/alle");
  await expect(worker.getByText("keine Berechtigung")).toBeVisible();
  await expect(worker.getByText("Wand im 2. OG")).toHaveCount(0);
  await worker.getByRole("link", { name: "Zur Startseite" }).click();
  await expect(worker.getByRole("heading", { name: "Heute", level: 1 })).toBeVisible();
  await worker.goto("/meldungen");

  // 3. Büro sieht beide Meldungen, das Foto nur über eine signierte URL.
  const office = await newPhone(newContext, base, "aoffice@example.test");
  // Startseite „Heute“ zeigt die offenen Meldungen als Aufgabe und führt direkt in die Liste.
  const task = office.getByRole("list", { name: "Heute" }).getByRole("link", { name: /offene Meldung/ });
  await expect(task).toContainText("neu seit dem letzten Ansehen");
  await task.click();
  await expect(office).toHaveURL(/\/meldungen\/alle$/);
  const card = office
    .getByRole("list", { name: "Offene Meldungen" })
    .getByRole("listitem")
    .filter({ hasText: "Wand im 2. OG" });
  const detail = await openReport(office, "Wand im 2. OG");
  await expect(detail).toContainText("Gemeldet von: Wanda Werkerin");
  const img = detail.getByRole("img", { name: "Foto zur Meldung: Mangel" });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  const photoUrl = (await img.getAttribute("src")) ?? "";
  expect(photoUrl).toMatch(/^\/api\/meldungen\/fotos\/[0-9a-f-]{36}\/vorschau\?exp=\d+&sig=/);
  expect((await office.request.get(photoUrl.split("?")[0] ?? "")).status()).toBe(403);

  // 4. Büro erledigt die Meldung; die Baustelle sieht den Stand.
  await detail.getByRole("button", { name: "Erledigt" }).click();
  await expect(detail).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await office.getByRole("link", { name: "Erledigt" }).click();
  await expect(
    office
      .getByRole("list", { name: "Erledigte Meldungen" })
      .getByRole("listitem")
      .filter({ hasText: "Wand im 2. OG" }),
  ).toBeVisible();
  await worker.reload();
  await expect(mine.getByRole("listitem").filter({ hasText: "Wand im 2. OG" })).toContainText("Erledigt am");
});

test("Meldungen ohne Foto: Baustelle meldet (auch offline), Büro sieht jede genau einmal", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const run = `${test.info().project.name} ${Date.now()}`;

  // 1. Online ohne Foto, mit Baustelle.
  const worker = await newPhone(newContext, base, "aworker1@example.test");
  // Von „Heute“ aus, mit der Hauptaktion unter dem Datum.
  await worker.getByRole("link", { name: "Meldung erfassen" }).click();
  await expect(worker).toHaveURL(/\/meldungen$/);
  await worker.getByRole("radio", { name: /Mangel/ }).check();
  await worker.getByLabel("Baustelle").selectOption({ label: "2026-041 – Treppenhaus streichen" });
  await worker.getByLabel("Was ist los?").fill(`Fensterbank beschädigt (${run})`);
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  const mine = worker.getByRole("list", { name: "Meine Meldungen" });
  // Mit Lauf-Kennung: dieselbe Person meldet auch im anderen Projekt (gleiche DB).
  await expect(
    mine.getByRole("listitem").filter({ hasText: `Fensterbank beschädigt (${run})` }),
  ).toContainText("Baustelle 2026-041", { timeout: 30_000 });

  // 2. Ohne Netz: wartet in der Outbox und kommt online genau einmal an.
  await worker.context().setOffline(true);
  await worker.getByRole("radio", { name: /Material fehlt/ }).check();
  await worker.getByLabel("Was ist los?").fill(`Spachtel fehlt (${run})`);
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(worker.getByText("1 Meldung wartet")).toBeVisible();
  await worker.context().setOffline(false);
  await worker.evaluate(() => window.dispatchEvent(new Event("online")));
  // Keine wartende Meldung mehr (auch nicht „2 Meldungen warten“, falls die erste nicht ankam).
  await expect(worker.getByText("1 Meldung wartet")).toHaveCount(0, { timeout: 30_000 });
  await expect(worker.getByText("Meldungen warten")).toHaveCount(0);
  await worker.reload();
  await expect(mine.getByRole("listitem").filter({ hasText: `Spachtel fehlt (${run})` })).toHaveCount(1);

  // 3. Büro sieht beide Meldungen genau einmal.
  const office = await newPhone(newContext, base, "aoffice@example.test");
  const open = office.getByRole("list", { name: "Offene Meldungen" }).getByRole("listitem");
  // Eine gefilterte Liste gilt nicht als angesehen: Die andere Meldung stand nicht darin.
  await office.goto("/meldungen/alle?art=defect");
  await expect(open.filter({ hasText: `Fensterbank beschädigt (${run})` })).toHaveCount(1);
  await hydrated(office);
  await worker.reload();
  await expect(mine.getByRole("listitem").filter({ hasText: `Spachtel fehlt (${run})` })).toContainText(
    "Gesendet, vom Büro noch nicht gesehen.",
  );
  await office.goto("/meldungen/alle");
  // Am Handy stehen die Filter hinter einem Knopf, mit gesetztem Filter sind sie offen.
  await hydrated(office);
  const search = office.getByRole("searchbox", { name: "Suche" });
  await expect(search).toBeHidden();
  await office.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(search).toBeVisible();
  await expect(open.filter({ hasText: `Fensterbank beschädigt (${run})` })).toHaveCount(1);
  await expect(open.filter({ hasText: `Spachtel fehlt (${run})` })).toHaveCount(1);
  // Die Baustelle sieht am Häkchen, dass das Büro die Liste geöffnet hat.
  const expectSeen = (text: string) =>
    expect(async () => {
      await worker.reload();
      await expect(mine.getByRole("listitem").filter({ hasText: text })).toContainText(
        "Das Büro hat die Meldung gesehen.",
        { timeout: 2_000 },
      );
    }).toPass({ timeout: 20_000 });
  await expectSeen(`Spachtel fehlt (${run})`);
  // Auch wenn die Liste im Büro offen bleibt und die Meldung von selbst erscheint.
  await worker.getByRole("radio", { name: /Material fehlt/ }).check();
  await worker.getByLabel("Was ist los?").fill(`Folie fehlt (${run})`);
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(open.filter({ hasText: `Folie fehlt (${run})` })).toHaveCount(1, { timeout: 30_000 });
  await expectSeen(`Folie fehlt (${run})`);

  // 4. Büro erledigt mit Antwort; die Baustelle sieht die Antwort bei ihrer Meldung.
  const card = open.filter({ hasText: `Fensterbank beschädigt (${run})` });
  const detail = await openReport(office, `Fensterbank beschädigt (${run})`);
  await expect(office).toHaveURL(/[?&]m=[0-9a-f-]{36}/);
  await hydrated(office);
  // Am Handy stehen „Erinnern“ und „In Arbeit“ in einer Zeile.
  const remind = await detail.getByRole("button", { name: "Erinnere mich in …" }).boundingBox();
  const start = await detail.getByRole("button", { name: "In Arbeit", exact: true }).boundingBox();
  expect(Math.abs((remind?.y ?? 0) - (start?.y ?? 100))).toBeLessThan(8);
  const reply = detail.getByLabel("Antwort an die Baustelle (optional)");
  await expect(reply).toHaveAccessibleDescription("Wird mit „Erledigt“ an die Baustelle gesendet.");
  await reply.fill("Tischler kommt Donnerstag.");
  await detail.getByRole("button", { name: "Erledigt" }).click();
  await expect(detail).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await worker.reload();
  await expect(
    mine.getByRole("listitem").filter({ hasText: `Fensterbank beschädigt (${run})` }),
  ).toContainText("Antwort vom Büro");
  await expect(
    mine.getByRole("listitem").filter({ hasText: `Fensterbank beschädigt (${run})` }),
  ).toContainText("Tischler kommt Donnerstag.");
  await expect(
    mine.getByRole("listitem").filter({ hasText: `Fensterbank beschädigt (${run})` }),
  ).not.toContainText("Gesehen");
});

test("Meldung mit Galeriefoto: Neu-Erzeugung ohne GPS, Vorschaubild in der Liste, Original mit Zoom", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const run = `${test.info().project.name} ${Date.now()}`;

  // Testbild 6000 x 3000 mit Gerätename, GPS-Daten und Drehung (EXIF), erfunden.
  const original = await sharp({ create: { width: 6000, height: 3000, channels: 3, background: "#4a7" } })
    .withMetadata({
      orientation: 6,
      exif: {
        IFD0: { Make: "Testgeraet" },
        IFD3: {
          GPSLatitudeRef: "N",
          GPSLatitude: "52/1 31/1 12/1",
          GPSLongitudeRef: "E",
          GPSLongitude: "13/1 24/1 18/1",
        },
      },
    })
    .jpeg()
    .toBuffer();
  expect(original.includes("Testgeraet")).toBe(true);

  const worker = await newPhone(newContext, base, "aworker2@example.test");
  await worker.goto("/meldungen");
  await worker.getByRole("radio", { name: /Schaden/ }).check();
  await worker.getByLabel("Was ist los?").fill(`Kratzer am Treppengeländer (${run})`);
  // Erst nach dem Laden der Seite (Hydration) reagiert die Auswahl; bis dahin wiederholen.
  await expect(async () => {
    await worker
      .locator('input[type="file"]')
      .setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: original });
    await expect(worker.getByRole("img", { name: "Foto zur Meldung", exact: true })).toBeVisible({
      timeout: 3_000,
    });
  }).toPass({ timeout: 20_000 });
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();

  const mine = worker.getByRole("list", { name: "Meine Meldungen" });
  const card = mine.getByRole("listitem").filter({ hasText: `Kratzer am Treppengeländer (${run})` });
  await expect(card).toBeVisible({ timeout: 30_000 });
  const thumb = card.getByRole("img", { name: "Foto zur Meldung: Schaden" });
  await expect.poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);

  // Der Job erzeugt das Vorschaubild kurz nach dem Upload; bis dahin liefert dieselbe Adresse das Original.
  // Danach: höchstens 480 px, ohne EXIF.
  const longestSide = async () => {
    await worker.reload();
    const src = await card.getByRole("img", { name: "Foto zur Meldung: Schaden" }).getAttribute("src");
    const res = await worker.request.get(src ?? "");
    expect(res.status()).toBe(200);
    const bytes = await res.body();
    expect(bytes.includes("Exif")).toBe(false);
    expect(bytes.includes("Testgeraet")).toBe(false);
    const size = await sharp(bytes).metadata();
    return Math.max(size.width ?? 0, size.height ?? 0);
  };
  await expect.poll(longestSide, { timeout: 60_000, intervals: [2_000] }).toBeLessThanOrEqual(480);

  // Detailansicht mit dem gespeicherten Original und Zoom: höchstens 4096 px, ohne EXIF/GPS, gedreht (hoch statt quer).
  await card.getByRole("link", { name: /Foto zur Meldung vergrößern/ }).click();
  await expect(worker).toHaveURL(/\/meldungen\/foto\/[0-9a-f-]{36}$/);
  const full = worker.getByRole("img", { name: "Foto zur Meldung", exact: true });
  await expect.poll(() => full.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(480);
  const stored = await worker.request.get((await full.getAttribute("src")) ?? "");
  expect(stored.status()).toBe(200);
  const storedBytes = await stored.body();
  const meta = await sharp(storedBytes).metadata();
  expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(4096);
  expect(meta.height ?? 0).toBeGreaterThan(meta.width ?? 0);
  expect(storedBytes.includes("Exif")).toBe(false);
  expect(storedBytes.includes("Testgeraet")).toBe(false);
  const before = (await full.boundingBox())?.width ?? 0;
  await worker.getByRole("button", { name: "Vergrößern" }).click();
  await expect.poll(async () => (await full.boundingBox())?.width ?? 0).toBeGreaterThan(before * 2);
});

test("Meldungen Büro: neue Art Bedenken, Filter, In Arbeit, Erinnerung", async ({ newContext, baseURL }) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const run = `${test.info().project.name} ${Date.now()}`;
  const text = `Untergrund feucht (${run})`;
  const office = await newPhone(newContext, base, "aoffice@example.test");

  await office.goto("/meldungen");
  await office.getByRole("radio", { name: /Bedenken/ }).check();
  await office.getByLabel("Was ist los?").fill(text);
  await office.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(office.getByText("Danke! Die Meldung ist angekommen.")).toBeVisible({ timeout: 30_000 });
  await expect(
    office.getByRole("list", { name: "Meine Meldungen" }).getByRole("listitem").filter({ hasText: text }),
  ).toBeVisible({ timeout: 15_000 });

  // Filter nach Art und Text; Hinweis zur Anzeigepflicht.
  // Nach der Ankunft lädt die Seite neu (Formular und LiveRefresh, router.refresh). In WebKit unterbricht
  // das ein gleichzeitiges goto („interrupted by another navigation“), daher bei Bedarf wiederholen.
  await expect(async () => {
    await office.goto(`/meldungen/alle?art=concern&q=${encodeURIComponent(run)}`);
  }).toPass({ timeout: 15_000 });
  const card = office.getByRole("listitem").filter({ hasText: text });
  await expect(card).toContainText("Frist beachten");
  await expect(office.getByText(/1 Meldung \(Offen\)/)).toBeVisible();
  await office.goto(`/meldungen/alle?art=defect&q=${encodeURIComponent(run)}`);
  await expect(office.getByText("Keine Treffer für diese Filter")).toBeVisible();

  // Erinnerung setzen und entfernen.
  await office.goto(`/meldungen/alle?q=${encodeURIComponent(run)}`);
  const detail = await openReport(office, text);
  await hydrated(office);
  // Wecker statt drei Punkte: Der Knopf öffnet nur Zeitspannen.
  await expect(
    detail.getByRole("button", { name: "Erinnere mich in …" }).locator("svg.lucide-alarm-clock"),
  ).toBeVisible();
  await detail.getByText("Erinnern", { exact: true }).click();
  // Ab 23 Uhr (Berlin) liegt „in 1 Stunde“ schon am nächsten Tag.
  const berlinDay = (d: Date) => d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  const now = new Date();
  const day = berlinDay(new Date(now.getTime() + 60 * 60 * 1000)) === berlinDay(now) ? "heute" : "morgen";
  await office.getByText("In 1 Stunde").click();
  await expect(detail).toContainText(`Erinnerung: ${day}`, { timeout: 15_000 });
  await detail.getByRole("button", { name: "Entfernen" }).click();
  await expect(detail).not.toContainText("Erinnerung:", { timeout: 15_000 });

  // „In Arbeit“: wandert in den Reiter „In Arbeit“.
  await detail.getByRole("button", { name: "In Arbeit", exact: true }).click();
  await expect(detail).toHaveCount(0);
  await expect(card).toHaveCount(0);
  // Der Filter bleibt beim Wechsel des Reiters.
  await office.getByRole("navigation", { name: "Status" }).getByRole("link", { name: "In Arbeit" }).click();
  await expect(office).toHaveURL(/status=in_progress/);
  await expect(office.getByLabel("Suche")).toHaveValue(run);
  await openReport(office, text);
  await expect(detail).toContainText("In Arbeit");
  // Zurück am Handy: dieselbe gefilterte Liste.
  await office.getByRole("link", { name: "Alle Meldungen" }).click();
  await expect(detail).toHaveCount(0);
  await expect(office).toHaveURL(/status=in_progress/);
  await expect(office.getByLabel("Suche")).toHaveValue(run);
  await openReport(office, text);
  await hydrated(office);
  await detail.getByRole("button", { name: "Erledigt" }).click();
  await expect(detail).toHaveCount(0);
  await expect(card).toHaveCount(0);
});

test("Meldungen Büro: Tafel ab Desktop-Breite, Filter bleiben, Statuswechsel per Knopf", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const run = `${test.info().project.name} ${Date.now()}`;
  const text = `Zugang versperrt (${run})`;
  const phone = await newPhone(newContext, base, "aoffice@example.test");
  await phone.goto("/meldungen");
  await phone.getByRole("radio", { name: /Behinderung/ }).check();
  await phone.getByLabel("Was ist los?").fill(text);
  await phone.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(phone.getByText("Danke! Die Meldung ist angekommen.")).toBeVisible({ timeout: 30_000 });

  // Desktop-Fenster: eigener Kontext ohne Handy-Eigenschaften.
  const context = await newContext({
    baseURL: base,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  await signIn(context, page, "aoffice@example.test", base);
  await page.goto(`/meldungen/alle?art=obstruction&q=${encodeURIComponent(run)}`);
  const views = page.getByRole("navigation", { name: "Ansicht" });
  await expect(views.getByRole("link", { name: "Liste" })).toHaveAttribute("aria-current", "page");
  await hydrated(page);
  await views.getByRole("link", { name: "Tafel" }).click();
  await expect(page).toHaveURL(/ansicht=tafel/);
  await expect(page).toHaveURL(/art=obstruction/);
  await expect(page.getByRole("navigation", { name: "Status" })).toBeHidden();

  const column = (name: RegExp) => page.getByRole("region", { name });
  const card = (name: RegExp) => column(name).getByRole("listitem").filter({ hasText: text });
  await expect(card(/^Offen/)).toContainText("Behinderung");
  await expect(card(/^Offen/)).toContainText("seit");
  await expect(column(/^Offen/).getByRole("heading")).toContainText("1");

  // Die Beschriftung passt in den Knopf (einzeilig, nichts ragt heraus).
  const take = card(/^Offen/).getByRole("button", { name: "In Arbeit", exact: true });
  expect(await take.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Statuswechsel per Knopf (kein Ziehen nötig), Filter und Ansicht bleiben.
  await card(/^Offen/)
    .getByRole("button", { name: "In Arbeit", exact: true })
    .click();
  await expect(card(/^In Arbeit/)).toBeVisible({ timeout: 15_000 });
  await expect(card(/^Offen/)).toHaveCount(0);
  await expect(page).toHaveURL(/ansicht=tafel/);
  await expect(page.getByLabel("Suche")).toHaveValue(run);
  await card(/^In Arbeit/)
    .getByRole("button", { name: "Erledigt" })
    .click();
  await expect(card(/^Erledigt/)).toBeVisible({ timeout: 15_000 });
  await expect(column(/^Erledigt/)).toContainText("Ältere erledigte in der Liste");
  await card(/^Erledigt/)
    .getByRole("button", { name: "Wieder öffnen" })
    .click();
  await expect(card(/^Offen/)).toBeVisible({ timeout: 15_000 });

  // Klick auf den Text öffnet die Detailansicht in der Liste, Filter bleiben.
  await card(/^Offen/)
    .getByRole("link", { name: text })
    .click();
  await expect(page).toHaveURL(/[?&]m=/);
  await expect(page).not.toHaveURL(/ansicht=tafel/);
  await expect(page).toHaveURL(/art=obstruction/);
  await expect(reportDetail(page, text).getByText("Gemeldet von:")).toBeVisible();
  // Am Rechner steht die Liste daneben.
  await expect(page.getByRole("list", { name: "Offene Meldungen" })).toContainText(text);

  // Unter Desktop-Breite gibt es keinen Umschalter; der Parameter wird ignoriert.
  // Nach dem Statuswechsel kann LiveRefresh die Seite noch neu laden; das unterbricht in WebKit das goto.
  await expect(async () => {
    await page.goto(`/meldungen/alle?ansicht=tafel&q=${encodeURIComponent(run)}`);
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: /^Offen/ })).toBeVisible();
  await page.setViewportSize({ width: 412, height: 800 });
  await expect(views).toBeHidden();
  await expect(page.getByRole("region", { name: /^Offen/ })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Status" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Offene Meldungen" })).toContainText(text);
  await context.close();
});

test("Neue Meldung: Fehler am Feld, Eingaben bleiben, Doppeltippen sendet nur einmal", async ({
  newContext,
  baseURL,
}) => {
  const run = `${test.info().project.name} ${Date.now()}`;
  const text = `Eimer umgekippt (${run})`;
  const page = await newPhone(newContext, baseURL ?? "", "aworker1@example.test");
  await page.goto("/meldungen");
  const send = page.getByRole("button", { name: "Meldung abschicken" });

  // Ohne Art: Fehler bei der Auswahl, der Text bleibt stehen, der Fokus springt zur Auswahl.
  await hydrated(page);
  await page.getByLabel("Was ist los?").fill(text);
  await send.click();
  await expect(page.getByText("Bitte wählen Sie aus, was Sie melden möchten.")).toBeVisible();
  await expect(page.getByLabel("Was ist los?")).toHaveValue(text);
  await expect(page.getByRole("radio", { name: /Material fehlt/ })).toBeFocused();

  // Mit Art, ohne Text: Fehler am Textfeld, verschwindet mit der Eingabe.
  await page.getByRole("radio", { name: /Schaden/ }).check();
  await expect(page.getByText("Bitte wählen Sie aus, was Sie melden möchten.")).toHaveCount(0);
  await page.getByLabel("Was ist los?").fill("");
  await send.click();
  await expect(page.getByLabel("Was ist los?")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("radio", { name: /Schaden/ })).toBeChecked();
  await page.getByLabel("Was ist los?").fill(text);
  await expect(page.getByLabel("Was ist los?")).not.toHaveAttribute("aria-invalid", "true");

  // Zweimal im selben Moment absenden, ohne dass React dazwischen neu rendert.
  await send.evaluate((button: HTMLButtonElement) => {
    button.form?.requestSubmit();
    button.form?.requestSubmit();
  });
  await expect(page.getByText("Danke! Die Meldung ist angekommen.")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(
    page.getByRole("list", { name: "Meine Meldungen" }).getByRole("listitem").filter({ hasText: text }),
  ).toHaveCount(1);
});

test("Büro öffnet eine Meldung von Heute, nimmt sie in Arbeit, alles stimmt nach dem Neuladen", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const run = `${test.info().project.name} ${Date.now()}`;
  const text = `Tapete löst sich (${run})`;
  const page = await newPhone(newContext, baseURL ?? "", "aoffice@example.test");
  await page.goto("/meldungen");
  await page.getByRole("radio", { name: /Mangel/ }).check();
  await page.getByLabel("Was ist los?").fill(text);
  await page.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(page.getByText("Danke! Die Meldung ist angekommen.")).toBeVisible({ timeout: 30_000 });

  // Neueste zuerst: der erste Eintrag der Vorschau ist diese Meldung. Ohne Meldungstext auf „Heute“.
  await expect(async () => {
    await page.goto("/");
  }).toPass({ timeout: 15_000 });
  await expect(page.getByText(text)).toHaveCount(0);
  await hydrated(page);
  await page.getByRole("list", { name: "Meldungen (Vorschau)" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/[?&]m=[0-9a-f-]{36}/);
  const entry = reportDetail(page, text);
  await expect(entry.getByText("Gemeldet von:")).toBeVisible();
  const link = page.url();

  await entry.getByRole("button", { name: "In Arbeit", exact: true }).click();
  await expect(entry).toHaveCount(0);
  await page.reload();
  await expect(entry).toHaveCount(0);

  // Alter Link nur mit der Meldung: öffnet den Reiter, in dem sie jetzt steht.
  await page.goto(`/meldungen/alle?m=${new URL(link).searchParams.get("m")}`);
  await expect(page.getByRole("link", { name: "Alle Meldungen" })).toHaveAttribute(
    "href",
    /status=in_progress/,
  );
  await expect(entry.getByText("Gemeldet von:")).toBeVisible();
  await entry.getByRole("button", { name: "Erledigt" }).click();
  await expect(entry).toHaveCount(0);

  // Alte Adresse aus Push-Nachrichten.
  await page.goto("/meldungen/alle?erledigt=1");
  await expect(page.getByRole("list", { name: "Erledigte Meldungen" })).toContainText(text);
});
