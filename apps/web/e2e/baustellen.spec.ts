import { expect, test } from "./fixtures";
import { hydrated, signInWithSession } from "./helpers";

test("Baustelle sieht aktive Baustellen ohne Kunden, Büro sucht mit Kunden und Abgeschlossenen", async ({
  newContext,
  baseURL,
}) => {
  const worker = await newContext();
  const workerPage = await worker.newPage();
  await signInWithSession(worker, workerPage, "aworker1@example.test", baseURL ?? "");
  await workerPage
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("link", { name: "Baustellen" })
    .click();
  const workerList = workerPage.getByRole("list", { name: "Baustellen" });
  await expect(workerList.getByRole("listitem")).toHaveCount(2);
  await expect(workerList).toContainText("Treppenhaus streichen");
  // Ohne Straße/PLZ (mögliche Wohnadresse), nur der Ort.
  await expect(workerList).toContainText("Musterstadt");
  await expect(workerList).not.toContainText("Musterweg");
  await expect(workerList).not.toContainText("Kunde:");
  await expect(workerPage.getByLabel("Auch abgeschlossene zeigen")).toHaveCount(0);
  // Die ganze Karte führt zur Baustelle, nicht nur der Name (Handschuhe).
  const card = workerList.getByRole("listitem").filter({ hasText: "Treppenhaus streichen" });
  const box = await card.boundingBox();
  await card.click({ position: { x: (box?.width ?? 100) - 20, y: (box?.height ?? 40) - 12 } });
  await expect(workerPage.getByRole("heading", { level: 1, name: /Treppenhaus streichen/ })).toBeVisible();
  await worker.close();

  const office = await newContext();
  const page = await office.newPage();
  await signInWithSession(office, page, "aoffice@example.test", baseURL ?? "");
  await page.goto("/baustellen");
  await page.getByLabel("Suchen (Nummer, Name, Ort, Straße)").fill("beispielhausen");
  await page.getByRole("button", { name: "Suchen" }).click();
  const list = page.getByRole("list", { name: "Baustellen" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Fassade Einfamilienhaus");
  await expect(list).toContainText("Kunde: Erika Mustermann");
  await expect(list).toContainText("11.–22.01.2027");

  await page.getByLabel("Suchen (Nummer, Name, Ort, Straße)").fill("");
  await page.getByLabel("Auch abgeschlossene zeigen").check();
  await page.getByRole("button", { name: "Suchen" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("listitem").last()).toContainText("Abgeschlossen");
  await office.close();
});

test("Baustellenseite: Reiter Meldungen und Fotos, Navigation nur mit sichtbarer Adresse", async ({
  newContext,
  baseURL,
}) => {
  const office = await newContext();
  const page = await office.newPage();
  await signInWithSession(office, page, "aoffice@example.test", baseURL ?? "");
  await page.goto("/baustellen");
  await page.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(page.getByRole("heading", { name: /Treppenhaus streichen/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Navigation starten" })).toHaveAttribute(
    "href",
    /google\.com\/maps\/dir\/\?api=1&destination=/,
  );
  await expect(page.getByRole("link", { name: "Meldung erfassen" })).toBeVisible();
  await page.getByRole("link", { name: /^Fotos \(/ }).click();
  await expect(page).toHaveURL(/ansicht=fotos/);
  await office.close();

  // Baustelle: nur Ort, keine Straße, daher keine Navigation.
  const worker = await newContext();
  const workerPage = await worker.newPage();
  await signInWithSession(worker, workerPage, "aworker1@example.test", baseURL ?? "");
  await workerPage.goto("/baustellen");
  await workerPage.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(workerPage.getByRole("link", { name: "Navigation starten" })).toHaveCount(0);
  await expect(workerPage.getByText("bekommen Sie vom Büro")).toBeVisible();
  await worker.close();
});

test("Baustellenliste: Suche, Filter, Sortierung und Scrollposition bleiben, kein seitliches Scrollen", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");
  // Niedriges Fenster, damit schon wenige Baustellen scrollen.
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto("/baustellen?alle=1");
  const sort = page.getByRole("combobox", { name: /^Sortierung/ });
  await expect(sort).toHaveValue("number:1");
  await hydrated(page);
  await sort.selectOption({ label: "Bezeichnung ↑" });
  await expect(page).toHaveURL(/alle=1&sort=name$/);
  // Suchen behält Sortierung und Filter.
  await page.getByRole("searchbox").fill("a");
  await page.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL(/q=a&sort=name&alle=1$/);
  await expect(sort).toHaveValue("name:0");
  // Die Suche lädt die Seite neu: ohne Hydrierung gingen die Tasten ins Leere.
  await hydrated(page);
  // Pfeiltasten allein sortieren nicht, erst Enter.
  await sort.focus();
  await sort.press("ArrowDown");
  await expect(page).toHaveURL(/q=a&sort=name&alle=1$/);
  await sort.press("Enter");
  await expect(page).not.toHaveURL(/q=a&sort=name&alle=1$/);
  await page.goBack();
  await expect(sort).toHaveValue("name:0");

  const list = page.getByRole("list", { name: "Baustellen" });
  const last = list.getByRole("listitem").last().getByRole("link");
  await last.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  const url = page.url();

  // Zurück-Link der Detailseite (auch nach Reiterwechsel) und Zurück-Taste.
  await last.click();
  await page.getByRole("link", { name: /^Fotos \(/ }).click();
  await expect(page).toHaveURL(/ansicht=fotos/);
  await page.getByRole("main").getByRole("link", { name: "Baustellen" }).click();
  await expect(page).toHaveURL(url);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
  await last.click();
  await expect(page.getByRole("link", { name: /^Fotos \(/ })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);

  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { level: 1, name: "Baustellen" })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  }
  // Am Rechner: Zeile anklickbar, nicht nur der Name.
  const row = page.getByRole("table").getByRole("row").nth(1);
  await expect(row.locator("xpath=ancestor::table//th[@aria-sort]")).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await row.click({ position: { x: 20, y: 20 } });
  await expect(page).toHaveURL(/\/baustellen\/[0-9a-f-]{36}$/);
});

test("Kernablauf: Heute, Baustelle, Meldung mit vorbelegter Baustelle", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aworker1@example.test", baseURL ?? "");
  await page
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("link", { name: "Baustellen" })
    .click();
  await page.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(page.getByRole("heading", { name: /Treppenhaus streichen/, level: 1 })).toBeVisible();
  await expect(page.getByText("Aktiv", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Meldung erfassen" }).click();
  await expect(page).toHaveURL(/\/meldungen\/neu\?baustelle=/);
  await expect(page.getByLabel("Baustelle").locator("option:checked")).toContainText("Treppenhaus streichen");
});
