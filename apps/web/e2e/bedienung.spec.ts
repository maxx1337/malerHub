import { currentPhone, expect, type NewContext, test } from "./fixtures";
import { hydrated, signInWithSession } from "./helpers";

/** Filter ohne Knopf und Downloads in der iPhone-App. Nur erfundene Seed-Personen. */
async function officePhone(newContext: NewContext, baseURL: string, init?: () => void) {
  const context = await newContext({ ...currentPhone(), baseURL });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  await signInWithSession(context, page, "aoffice@example.test", baseURL);
  return { context, page };
}

test("Filter wirken ohne Knopf, Texteingabe nach kurzer Pause", async ({ newContext, baseURL }) => {
  const { context, page } = await officePhone(newContext, baseURL ?? "");
  await page.goto("/meldungen/alle");
  await hydrated(page);
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByRole("button", { name: "Filtern" })).toHaveCount(0);

  const search = page.getByRole("searchbox", { name: "Suche" });
  await search.pressSequentially("gibtesnicht", { delay: 20 });
  await expect(page).toHaveURL(/\?q=gibtesnicht$/);
  await expect(page.getByText("Keine Treffer für diese Filter")).toBeVisible();
  await expect(search).toBeFocused();

  // Auswahl wirkt sofort.
  await page.getByLabel("Art").selectOption({ index: 1 });
  await expect(page).toHaveURL(/art=[a-z_]+&q=gibtesnicht/);

  // Zurücksetzen leert auch die Felder.
  await page.getByRole("link", { name: "Filter zurücksetzen" }).click();
  await expect(page).toHaveURL(/\/meldungen\/alle$/);
  await expect(search).toHaveValue("");
  await expect(page.getByLabel("Art")).toHaveValue("");
  await context.close();
});

test("iPhone-App: Download geht ins Teilen-Menü, die Seite bleibt", async ({ newContext, baseURL }) => {
  // Nachgebildet: App vom Startbildschirm; das erste Teilen lehnt Safari ab (Antippen zu lange her).
  const { context, page } = await officePhone(newContext, baseURL ?? "", () => {
    const shared: string[] = [];
    let calls = 0;
    Object.assign(window, { shared });
    Object.defineProperty(navigator, "standalone", { value: true });
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      value: async ({ files }: { files: File[] }) => {
        calls++;
        if (calls === 1) throw new DOMException("zu spät", "NotAllowedError");
        shared.push(...files.map((f) => `${f.name} ${f.type}`));
      },
    });
  });
  await page.goto("/konto");
  await hydrated(page);
  await page.getByRole("link", { name: "Meine Daten herunterladen" }).click();
  const dialog = page.getByRole("dialog", { name: "Datei" });
  await dialog.getByRole("button", { name: "Sichern oder teilen" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual([
    expect.stringMatching(/^malerhub-meine-daten\.json application\/json/),
  ]);
  await expect(page).toHaveURL(/\/konto$/);
  await context.close();
});
