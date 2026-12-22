import { expect, test } from "./fixtures";
import { signInWithSession } from "./helpers";

test("Aushänge: Büro schreibt, Baustelle sieht ihn unter Heute als neu, Büro ändert und löscht", async ({
  newContext,
  baseURL,
}) => {
  const base = baseURL ?? "";
  const run = Date.now().toString(36);
  const title = `Betriebsurlaub ${run}`;

  const officeContext = await newContext();
  const office = await officeContext.newPage();
  await signInWithSession(officeContext, office, "aoffice@example.test", base);
  await office.goto(`${base}/aushaenge`);
  await office.getByRole("link", { name: "Neuer Aushang" }).click();
  await office.getByLabel("Überschrift").fill(title);
  await office.getByLabel("Text").fill("Vom 24.12. bis 1.1. ist das Büro geschlossen.");
  await office.getByLabel("Oben anheften").check();
  await office.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(office).toHaveURL(/\/aushaenge$/);
  const list = office.getByRole("list", { name: "Aushänge" });
  await expect(list.getByRole("article", { name: title })).toContainText("Angeheftet");
  // Für die schreibende Person nicht „neu“.
  await expect(list.getByRole("article", { name: title })).not.toContainText("Neu");

  // Baustelle: Aufgabe unter „Heute“, führt zur Liste, danach nicht mehr neu.
  const workerContext = await newContext();
  const worker = await workerContext.newPage();
  await signInWithSession(workerContext, worker, "aworker1@example.test", base);
  const task = worker.getByRole("list", { name: "Heute" }).getByRole("link", { name: /neuer Aushang/ });
  await expect(task).toBeVisible();
  await task.click();
  await expect(worker).toHaveURL(/\/aushaenge$/);
  const article = worker.getByRole("article", { name: title });
  await expect(article).toContainText("Neu");
  await expect(article).toContainText("Büro geschlossen");
  await expect(worker.getByRole("link", { name: "Neuer Aushang" })).toHaveCount(0);
  await expect(worker.getByRole("link", { name: /Bearbeiten/ })).toHaveCount(0);
  await expect
    .poll(async () => {
      await worker.goto(`${base}/`);
      return worker
        .getByRole("list", { name: "Heute" })
        .getByRole("link", { name: /neuer Aushang/ })
        .count();
    })
    .toBe(0);

  // Büro ändert und löscht.
  const edit = office.getByRole("link", { name: `Bearbeiten: ${title}` });
  expect((await edit.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await edit.click();
  await office.getByLabel("Überschrift").fill(`${title} (geändert)`);
  await office.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(office.getByRole("article", { name: `${title} (geändert)` })).toBeVisible();
  await office.getByRole("link", { name: `Bearbeiten: ${title} (geändert)` }).click();
  await office.getByRole("button", { name: "Aushang löschen" }).click();
  await office.getByRole("button", { name: "Ja, löschen" }).click();
  await expect(office).toHaveURL(/\/aushaenge$/);
  await expect(office.getByRole("article", { name: `${title} (geändert)` })).toHaveCount(0);

  await officeContext.close();
  await workerContext.close();
});

test("Aushang formatieren: Knöpfe, Tastatur und Vorschau, Anzeige ohne Formatierungszeichen", async ({
  newContext,
  baseURL,
}) => {
  const base = baseURL ?? "";
  const title = `Inventur ${Date.now().toString(36)}`;
  const context = await newContext();
  const page = await context.newPage();
  await signInWithSession(context, page, "aoffice@example.test", base);
  await page.goto(`${base}/aushaenge/neu`);
  await page.getByLabel("Überschrift").fill(title);
  // Genau: „Angezeigter Text“ im Link-Dialog enthält das Wort auch.
  const field = page.getByRole("textbox", { name: "Text", exact: true });
  const tools = page.getByRole("toolbar", { name: "Formatierung" });
  const preview = page.getByRole("region", { name: "Vorschau" });

  // Reiner Text braucht keine Vorschau.
  await field.fill("Ab Montag");
  await expect(preview).toHaveCount(0);

  // Wort am Cursor fett, Rückgängig geht weiter.
  await tools.getByRole("button", { name: "Fett" }).click();
  await expect(field).toHaveValue("Ab **Montag**");
  await expect(field).toBeFocused();
  await expect(preview.getByText("Montag", { exact: true })).toHaveCSS("font-weight", "700");
  await field.press("Control+z");
  await expect(field).toHaveValue("Ab Montag");
  await field.press("End");
  await field.press("Control+b");
  await expect(field).toHaveValue("Ab **Montag**");

  // Liste: Enter setzt sie fort, Enter auf leerem Punkt beendet sie.
  await field.press("End");
  await field.press("Enter");
  await tools.getByRole("button", { name: "Liste" }).click();
  await page.keyboard.type("Farben");
  await field.press("Enter");
  await page.keyboard.type("Leitern");
  await field.press("Enter");
  await field.press("Enter");
  await page.keyboard.type("Danke");
  await expect(field).toHaveValue("Ab **Montag**\n- Farben\n- Leitern\n\nDanke");

  // Link: Dialog fragt Adresse und Text ab, prüft die Adresse, lässt sich ändern und entfernen.
  const withoutLink = await field.inputValue();
  await field.press("Shift+Home");
  await tools.getByRole("button", { name: "Link" }).click();
  const insert = page.getByRole("dialog", { name: "Link einfügen" });
  await expect(insert.getByLabel("Angezeigter Text")).toHaveValue("Danke");
  await insert.getByLabel("Adresse").fill("kein Link");
  await insert.getByRole("button", { name: "Link einfügen" }).click();
  await expect(insert.getByLabel("Adresse")).toHaveAttribute("aria-invalid", "true");
  await expect(insert.getByLabel("Adresse")).toBeFocused();
  await insert.getByLabel("Adresse").fill("example.test/plan");
  await insert.getByLabel("Adresse").press("Enter");
  await expect(insert).toHaveCount(0);
  await expect(field).toHaveValue(/\n\n\[Danke\]\(https:\/\/example\.test\/plan\)$/);
  await expect(field).toBeFocused();
  await expect(page).toHaveURL(/\/aushaenge\/neu$/);
  await expect(preview.getByRole("link", { name: "Danke" })).toHaveAttribute(
    "href",
    "https://example.test/plan",
  );
  await tools.getByRole("button", { name: "Link" }).click();
  await page
    .getByRole("dialog", { name: "Link ändern" })
    .getByRole("button", { name: "Link entfernen" })
    .click();
  await expect(field).toHaveValue(withoutLink);

  for (const button of await tools.getByRole("button").all()) {
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  }

  // Zu langer Text wird nicht still gekürzt, sondern gemeldet und nicht gesendet.
  const text = await field.inputValue();
  await field.fill("x".repeat(4012));
  await expect(page.getByText("12 Zeichen zu viel. Bitte den Text kürzen.")).toBeVisible();
  await page.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("x".repeat(4012));
  await field.fill(text);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");

  // Abgelehnt (Datum vorbei, am Browser vorbei): die Eingaben bleiben stehen.
  await page.getByLabel("Gilt bis").evaluate((el) => el.removeAttribute("min"));
  await page.getByLabel("Gilt bis").fill("2020-01-01");
  await page.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(page.getByText("Das Ablaufdatum liegt in der Vergangenheit.")).toBeVisible();
  await expect(page.getByLabel("Überschrift")).toHaveValue(title);
  await expect(field).toHaveValue(/Leitern/);
  await page.getByLabel("Gilt bis").fill("");
  await page.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(page).toHaveURL(/\/aushaenge$/);

  const article = page.getByRole("article", { name: title });
  await expect(article.getByRole("listitem")).toHaveText(["Farben", "Leitern"]);
  await expect(article.locator("strong")).toHaveText("Montag");
  await expect(article).not.toContainText("**");

  await page.getByRole("link", { name: `Bearbeiten: ${title}` }).click();
  await expect(page.getByLabel("Text")).toHaveValue("Ab **Montag**\n- Farben\n- Leitern\n\nDanke");
  await page.getByRole("button", { name: "Aushang löschen" }).click();
  await page.getByRole("button", { name: "Ja, löschen" }).click();
  await expect(page).toHaveURL(/\/aushaenge$/);
  await context.close();
});
