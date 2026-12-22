import { expect, test } from "./fixtures";
import { signInWithSession } from "./helpers";

test("App-Rahmen: Handy nur Bottom-Navigation mit Mehr, Tablet obere Leiste mit Menü, Rechner Seitenleiste", async ({
  page,
  context,
  baseURL,
}) => {
  // Test-Sitzung statt Einladung: die Einladungs-Schnittstelle hat eine Grenze von 10 je 5 Minuten.
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");

  // Handy: Bottom-Navigation (höchstens 5 Ziele), keine Seitenleiste, schmale Spalte.
  const bottom = page.getByRole("navigation", { name: "Hauptnavigation" });
  const sidebar = page.getByRole("complementary");
  await expect(bottom).toBeVisible();
  await expect(sidebar).toBeHidden();
  await expect(bottom.getByRole("listitem")).toHaveCount(5);
  await expect(bottom.getByRole("link", { name: "Start" })).toHaveAttribute("aria-current", "page");
  const phoneWidth = (await page.locator("main").boundingBox())?.width ?? 0;
  expect(phoneWidth).toBeLessThanOrEqual(448);

  // Am Handy gibt es keine obere Leiste: die Seite beginnt mit der Überschrift.
  const topbar = page.getByRole("banner");
  await expect(topbar).toBeHidden();
  await expect(page.getByRole("button", { name: "Menü öffnen" })).toBeHidden();
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(title?.y ?? 99).toBeLessThan(32);
  // Abgekürzter Text in der Leiste, voller Name für Screenreader.
  await expect(bottom.getByRole("link", { name: "Führerscheinkontrolle" })).toHaveText("Führersch.");

  // „Mehr“: Wortmarke, Name, übrige Bereiche und Abmelden; Auswahl schließt es und navigiert.
  await bottom.getByRole("button", { name: "Mehr" }).click();
  const sheet = page.getByRole("dialog", { name: "Mehr" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("MalerHub", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Alex Admin")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Abmelden" })).toBeVisible();
  await sheet.getByRole("link", { name: "Protokoll" }).click();
  await expect(page).toHaveURL(/\/verwaltung\/protokoll$/);
  await expect(sheet).toBeHidden();

  // Tablet: nur die obere Leiste mit Menü, aktive Seite markiert; Escape gibt den Fokus zurück.
  // Erst nach dem Laden: das Skelett hat einen eigenen Rahmen, der Wechsel zur Seite schließt das Menü.
  await expect(page.getByText("Wird geladen …")).toHaveCount(0);
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(bottom).toBeHidden();
  await expect(sidebar).toBeHidden();
  await expect(topbar).toContainText("Alex Admin");
  await topbar.getByRole("button", { name: "Menü öffnen" }).click();
  const menu = page.getByRole("dialog", { name: "MalerHub" });
  await expect(menu.getByRole("link", { name: "Protokoll" })).toHaveAttribute("aria-current", "page");
  await expect(menu.getByRole("button", { name: "Abmelden" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(topbar.getByRole("button", { name: "Menü öffnen" })).toBeFocused();
  // Auswahl schließt das Menü und navigiert.
  await topbar.getByRole("button", { name: "Menü öffnen" }).click();
  await menu.getByRole("link", { name: "Team" }).click();
  await expect(page).toHaveURL(/\/team$/);
  await expect(menu).toBeHidden();

  // Rechner: Seitenleiste mit Text, Inhalt breiter.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(topbar).toBeHidden();
  await expect(sidebar.getByRole("button", { name: "Abmelden" })).toBeInViewport();
  await sidebar.getByRole("link", { name: "Baustellen" }).click();
  await expect(page).toHaveURL(/\/baustellen$/);
  await expect(sidebar.getByRole("link", { name: "Baustellen" })).toHaveAttribute("aria-current", "page");
  await expect(sidebar.getByRole("link", { name: "Start" })).not.toHaveAttribute("aria-current", "page");
  expect((await sidebar.boundingBox())?.width ?? 0).toBeGreaterThan(200);
  const deskWidth = (await page.locator("main").boundingBox())?.width ?? 0;
  expect(deskWidth).toBeGreaterThan(600);

  // Einklappen bleibt nach dem Neuladen erhalten (Cookie, Server rendert gleich richtig).
  await sidebar.getByRole("button", { name: "Seitenleiste einklappen" }).click();
  await page.reload();
  expect((await sidebar.boundingBox())?.width ?? 0).toBeLessThan(120);
  await sidebar.getByRole("button", { name: "Seitenleiste ausklappen" }).click();

  // Zurück auf Handy-Breite: Seitenleiste weg, Bottom-Navigation da.
  await page.setViewportSize({ width: 412, height: 800 });
  await expect(sidebar).toBeHidden();
  await expect(bottom).toBeVisible();
});

test("Büro am Rechner: Baustellen und Protokoll als Tabelle, am Handy nur Karten", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");

  // Handy: Tabelle ist ausgeblendet, die Kartenliste bleibt.
  await page.goto("/baustellen");
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Baustellen" })).toBeVisible();

  // Desktop: Tabelle mit sortierbaren Spalten, Kartenliste weg.
  await page.setViewportSize({ width: 1280, height: 800 });
  const table = page.getByRole("table", { name: "Baustellen (Tabelle)" });
  await expect(table).toBeVisible();
  await expect(page.getByRole("list", { name: "Baustellen" })).toBeHidden();
  await table.getByRole("link", { name: "Bezeichnung" }).click();
  await expect(page).toHaveURL(/sort=name$/);
  await expect(table.getByRole("columnheader", { name: /Bezeichnung/ })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await table.getByRole("link", { name: "Bezeichnung" }).click();
  await expect(page).toHaveURL(/sort=name&ab=1$/);
  await expect(table.getByRole("columnheader", { name: /Bezeichnung/ })).toHaveAttribute(
    "aria-sort",
    "descending",
  );

  // Protokoll: Tabelle und Filter nach Aktion.
  await page.goto("/verwaltung/protokoll");
  const audit = page.getByRole("table", { name: "Protokoll (Tabelle)" });
  await expect(audit).toBeVisible();
  await page.getByLabel("Aktion").selectOption("view");
  await page.getByRole("button", { name: "Filtern" }).click();
  await expect(page).toHaveURL(/aktion=view/);
  await expect(audit.getByRole("cell", { name: "angesehen" }).first()).toBeVisible();
  await expect(audit.getByRole("cell", { name: "gelöscht" })).toHaveCount(0);

  // Ungültige Filterwerte (auch Namen aus dem Objekt-Prototyp) werden ignoriert, kein Fehler.
  const bad = await page.goto("/verwaltung/protokoll?aktion=constructor&bereich=toString");
  expect(bad?.status()).toBe(200);
  await expect(audit).toBeVisible();
});
