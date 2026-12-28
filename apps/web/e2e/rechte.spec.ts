import { expect, test } from "./fixtures";
import { hydrated, signInWithSession } from "./helpers";

/**
 * Konfigurierbare Rechte (ADR 0031): Admin schaltet einer Person „Meldungen erledigen“ frei, danach
 * sieht diese Person die Liste aller Meldungen. Zum Schluss wieder zurücknehmen (andere Tests
 * erwarten den Standard).
 */
test("Rechte: Zuständigkeit für eine Person freischalten und zurücknehmen", async ({
  page,
  context,
  baseURL,
}) => {
  const person = "Wanda Werkerin";
  const zustaendigkeit = async (on: boolean) => {
    await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");
    await page.goto("/verwaltung/rechte?ansicht=personen");
    await expect(page.getByRole("heading", { name: "Rechte", level: 1 })).toBeVisible();
    await page.getByRole("list", { name: "Personen" }).getByRole("link", { name: person }).click();
    const item = page.getByRole("region", { name: "Gewählte Person" });
    await expect(item.getByRole("heading", { name: person })).toBeVisible();
    await hydrated(page);
    const box = item.getByRole("checkbox", { name: "Meldungen erledigen", exact: true });
    if (on) await box.check();
    else await box.uncheck();
    // Auswirkung vor dem Speichern, auch das eingeschlossene Recht (entfällt ohne Änderung).
    if (on) {
      await expect(item).toContainText("Neu ausgewählt");
      await expect(item).toContainText("Neu: Alle Meldungen sehen, Meldungen erledigen");
    }
    // Eingeschlossenes Recht wird mit angehakt und gesperrt.
    await expect(item.getByRole("checkbox", { name: "Alle Meldungen sehen", exact: true })).toBeChecked({
      checked: on,
    });
    await item.getByRole("button", { name: "Speichern" }).click();
    await expect(item.getByText("Gespeichert.")).toBeVisible();
    await context.clearCookies();
  };

  // Ausgangslage herstellen (die E2E-Datenbank bleibt zwischen Läufen bestehen).
  await zustaendigkeit(false);
  await signInWithSession(context, page, "aworker2@example.test", baseURL ?? "");
  await page.goto("/meldungen/alle");
  await expect(page.getByText("Dafür haben Sie keine Berechtigung.")).toBeVisible();
  await context.clearCookies();

  await zustaendigkeit(true);
  try {
    await signInWithSession(context, page, "aworker2@example.test", baseURL ?? "");
    await page.goto("/meldungen/alle");
    await expect(page.getByRole("heading", { name: "Meldungen", level: 1 })).toBeVisible();
    await expect(page.getByText("Dafür haben Sie keine Berechtigung.")).toHaveCount(0);
    await context.clearCookies();
  } finally {
    await zustaendigkeit(false);
  }
});
