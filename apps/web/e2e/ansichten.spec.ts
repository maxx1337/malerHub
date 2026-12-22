import { expect, test } from "./fixtures";
import { signInWithSession } from "./helpers";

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

  // Zwei Meldungen anlegen, damit die Liste mit Detail etwas zeigt.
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
    const mitDetail = stufe === "tabletBreit" || stufe === "desktop";
    const rechner = stufe === "desktopKlein" || stufe === "desktop";

    // Liste mit Detail (Meldungen): ab 800 px Containerbreite zwei Spalten, sonst die Kartenliste.
    await page.goto("/meldungen/alle");
    const auswahl = page.getByRole("navigation", { name: "Meldungen (Auswahl)" });
    await expect(page.getByRole("list", { name: "Offene Meldungen" })).toBeVisible({ visible: !mitDetail });
    if (mitDetail) {
      await expect(auswahl).toBeVisible();
      await auswahl.getByRole("link", { name: new RegExp(`Spachtel fehlt \\(${run}\\)`) }).click();
      await expect(page).toHaveURL(/[?&]m=/);
      const detail = page.getByRole("region", { name: "Meldung (Detail)" });
      await expect(detail).toContainText(`Spachtel fehlt (${run})`);
      await expect(detail).not.toContainText(`Fensterbank beschädigt (${run})`);
      await expect(
        auswahl.getByRole("link", { name: new RegExp(`Spachtel fehlt \\(${run}\\)`) }),
      ).toHaveAttribute("aria-current", "true");
    } else {
      await expect(auswahl).toBeHidden();
    }

    // Tabelle erst ab Desktop (1024 px), darunter Karten.
    await page.goto("/baustellen");
    await expect(page.getByRole("table", { name: "Baustellen (Tabelle)" })).toBeVisible({
      visible: rechner,
    });
    await expect(page.getByRole("list", { name: "Baustellen" })).toBeVisible({
      visible: !rechner,
    });

    // Team: gleiche Einträge als Karten (Handy, Tablet hoch) oder Zeilen mit Spalten (ab 960 px Platz).
    await page.goto("/team");
    const personen = page.getByRole("list", { name: "Personen im Team" });
    await expect(personen.getByRole("button", { name: /^Weitere Aktionen für / }).first()).toBeVisible();
    await expect(page.getByText("Person und Rolle")).toBeVisible({ visible: mitDetail });

    // Aktionen: am Handy Bottom-Sheet, ab Tablet Menü.
    const aktionen = page.getByRole("button", { name: /^Weitere Aktionen für / }).first();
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
  await page
    .getByRole("button", { name: /^Weitere Aktionen für / })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Rolle ändern" }).click();
  const dialog = page.getByRole("dialog", { name: /^Rolle von / });
  await expect(dialog).toBeVisible();
  // Mitte des Fensters (Dialog), nicht am unteren Rand (Sheet).
  const box = await dialog.boundingBox();
  expect(box && box.y + box.height < VIEWPORTS.tabletBreit.height - 20).toBe(true);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();
});
