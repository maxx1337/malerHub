import { expect, test } from "@playwright/test";
import { signInWithSession } from "./helpers";

test("Büro am Rechner: Seitenleiste, breiter Inhalt; am Handy keine Seitenleiste", async ({
  page,
  context,
  baseURL,
}) => {
  // Test-Sitzung statt Einladung: die Einladungs-Schnittstelle hat eine Grenze von 10 je 5 Minuten.
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");

  // Handy: keine Seitenleiste, schmale Spalte.
  await expect(page.getByRole("navigation", { name: "Bereiche" })).toHaveCount(1);
  const phoneWidth = (await page.locator("main").boundingBox())?.width ?? 0;
  expect(phoneWidth).toBeLessThanOrEqual(448);

  // Desktop: Seitenleiste mit allen Bereichen, Inhalt breiter.
  await page.setViewportSize({ width: 1280, height: 800 });
  const sidebar = page.getByRole("complementary");
  await expect(sidebar).toBeVisible();
  await sidebar.getByRole("link", { name: "Baustellen" }).click();
  await expect(page).toHaveURL(/\/baustellen$/);
  await expect(sidebar.getByRole("link", { name: "Baustellen" })).toHaveAttribute("aria-current", "page");
  await expect(sidebar.getByRole("link", { name: "Start" })).not.toHaveAttribute("aria-current", "page");
  const deskWidth = (await page.locator("main").boundingBox())?.width ?? 0;
  expect(deskWidth).toBeGreaterThan(600);

  // Zurück auf Handy-Breite: Seitenleiste weg.
  await page.setViewportSize({ width: 412, height: 800 });
  await expect(sidebar).toBeHidden();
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
