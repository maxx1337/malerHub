import { expect, test } from "@playwright/test";
import { signInWithSession } from "./helpers";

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
    await page.goto("/verwaltung/rechte");
    await expect(page.getByRole("heading", { name: "Rechte", level: 1 })).toBeVisible();
    const item = page
      .getByRole("list", { name: "Personen" })
      .getByRole("listitem")
      .filter({ hasText: person });
    await item.locator("summary").click();
    const box = item.getByRole("checkbox", { name: "Meldungen erledigen", exact: true });
    if (on) await box.check();
    else await box.uncheck();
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
