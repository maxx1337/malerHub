import { expect, test } from "./fixtures";
import { openReport, reportDetail, signInWithSession } from "./helpers";

/**
 * Einheitliche Ansichten (docs/design.md, Layout-Stufen): dieselben Seiten in den Stufen Handy,
 * Tablet hoch, Tablet breit (ein Pixel vor Desktop), Desktop klein (1024 px, die Seitenleiste nimmt dort
 * Platz weg) und Desktop. Ein Browser, die Fenstergröße wechselt im Test.
 */
const VIEWPORTS = {
  handy: { width: 412, height: 800 },
  tabletHoch: { width: 820, height: 1180 },
  tabletBreit: { width: 1023, height: 768 },
  desktopKlein: { width: 1024, height: 768 },
  desktop: { width: 1280, height: 800 },
} as const;

test("Ansichten: Liste mit Detail, Tabelle und Raster je nach Stufe", async ({ page, context, baseURL }) => {
  test.setTimeout(180_000);
  const run = Date.now().toString(36);
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");

  // Zwei Meldungen anlegen, damit die Liste etwas zeigt.
  await page.goto("/meldungen");
  for (const text of [`Fensterbank beschädigt (${run})`, `Spachtel fehlt (${run})`]) {
    await page.getByRole("radio", { name: /Mangel/ }).check();
    await page.getByLabel("Was ist los?").fill(text);
    await page.getByRole("button", { name: "Meldung abschicken" }).click();
    await expect(page.getByRole("list", { name: "Meine Meldungen" })).toContainText(text, {
      timeout: 30_000,
    });
  }

  for (const [stufe, size] of Object.entries(VIEWPORTS)) {
    await page.setViewportSize(size);
    // Platz im Inhalt ab 800 px: bei 1024 px neben der Seitenleiste nicht, dort eine Spalte.
    const mitSpalten = stufe === "tabletBreit" || stufe === "desktop";

    // Neue Meldung: Formular höchstens 640 px, „Meine Meldungen“ daneben, sobald Platz ist.
    await page.goto("/meldungen");
    const formular = page.getByRole("form", { name: "Neue Meldung" });
    const meine = page.getByRole("heading", { name: "Meine Meldungen" });
    await expect(formular).toBeVisible();
    await expect(page.getByRole("link", { name: "Meine Meldungen" })).toBeVisible({ visible: !mitSpalten });
    await expect(async () => {
      const links = await formular.boundingBox();
      const rechts = await meine.boundingBox();
      if (!links || !rechts) throw new Error("Formular oder Überschrift fehlt");
      expect(links.width, stufe).toBeLessThanOrEqual(640);
      expect(rechts.x >= links.x + links.width, stufe).toBe(mitSpalten);
    }).toPass();

    // Meldungen (Büro): ab 800 px Platz Liste neben Detail, darunter ein eigener Bildschirm. Adresse trägt die Auswahl.
    await page.goto("/meldungen/alle");
    const liste = page.getByRole("list", { name: "Offene Meldungen" });
    await expect(liste).toBeVisible();
    await expect(page.getByText("Wählen Sie links eine Meldung")).toBeVisible({ visible: mitSpalten });
    await openReport(page, `Spachtel fehlt (${run})`);
    await expect(page).toHaveURL(/[?&]m=/);
    await page.reload();
    await expect(reportDetail(page, `Spachtel fehlt (${run})`)).toBeVisible();
    await expect(liste).toBeVisible({ visible: mitSpalten });
    const zurueck = page.getByRole("link", { name: "Alle Meldungen" });
    await expect(zurueck).toBeVisible({ visible: !mitSpalten });
    if (!mitSpalten) {
      await zurueck.click();
      await expect(liste).toBeVisible();
    }

    // Baustellen: Tabelle erst ab 960 px Platz im Inhalt (bei 1024 px neben der Seitenleiste Liste).
    await page.goto("/baustellen");
    await expect(page.getByRole("table", { name: "Baustellen (Tabelle)" })).toBeVisible({
      visible: stufe === "desktop",
    });
    await expect(page.getByRole("list", { name: "Baustellen" })).toBeVisible({
      visible: stufe !== "desktop",
    });

    // Team: gleiche Einträge als Karten (Handy, Tablet hoch) oder Zeilen mit Spalten (ab 960 px Platz).
    await page.goto("/team");
    const personen = page.getByRole("list", { name: "Personen im Team" });
    await expect(personen.getByRole("button", { name: /^Weitere Aktionen für / }).first()).toBeVisible();
    await expect(page.getByText("Person und Rolle")).toBeVisible({ visible: mitSpalten });

    // Aktionen: am Handy Bottom-Sheet, ab Tablet Menü.
    // Feste Person: Der eigene Eintrag (Alex Admin) hat keine Rollenwahl, und die Reihenfolge schwankt.
    const aktionen = page.getByRole("button", { name: "Weitere Aktionen für Bea Büro" });
    await aktionen.click();
    if (stufe === "handy") {
      await expect(page.getByRole("dialog", { name: /^Weitere Aktionen für / })).toBeVisible();
      await expect(page.getByRole("menu")).toHaveCount(0);
    } else {
      await expect(page.getByRole("menu")).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "Rolle ändern" })).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: /^Weitere Aktionen für / })).toHaveCount(0);
  }
});

test("Ansichten: Rückfrage und Rollenwahl als Dialog statt Browser-Dialog", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");
  await page.setViewportSize(VIEWPORTS.tabletBreit);
  await page.goto("/team");
  await page.getByRole("button", { name: "Weitere Aktionen für Bea Büro" }).click();
  await page.getByRole("menuitem", { name: "Rolle ändern" }).click();
  const dialog = page.getByRole("dialog", { name: /^Rolle von / });
  await expect(dialog).toBeVisible();
  // Mitte des Fensters (Dialog), nicht am unteren Rand (Sheet).
  const box = await dialog.boundingBox();
  expect(box && box.y + box.height < VIEWPORTS.tabletBreit.height - 20).toBe(true);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();
});
