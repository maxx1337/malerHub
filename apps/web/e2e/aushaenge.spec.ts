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
  // Formatieren mit den Knöpfen, die Vorschau zeigt das Ergebnis, Strg+Z nimmt es zurück.
  const text = office.getByRole("textbox", { name: "Text" });
  const tools = office.getByRole("toolbar", { name: "Formatierung" });
  const preview = office.getByRole("region", { name: "Vorschau" });
  await text.fill("Vom 24.12. bis 1.1. ist das Büro geschlossen.");
  await text.selectText();
  await tools.getByRole("button", { name: "Fett" }).click();
  await expect(preview.locator("strong")).toHaveText("Vom 24.12. bis 1.1. ist das Büro geschlossen.");
  await text.press("ControlOrMeta+z");
  await expect(preview.locator("strong")).toHaveCount(0);
  await text.selectText();
  await tools.getByRole("button", { name: "Fett" }).click();
  await text.press("End");
  await text.pressSequentially("\n\nBitte noch:\n\n- Lager aufräumen\nFenster schließen");
  await expect(preview.getByRole("listitem")).toHaveText(["Lager aufräumen", "Fenster schließen"]);
  await office.getByLabel("Oben anheften").check();
  // Lehnt der Server ab (Datum vorbei), bleiben alle Eingaben stehen.
  const expires = office.getByLabel("Gilt bis");
  await expires.evaluate((el) => el.removeAttribute("min"));
  await expires.fill("2020-01-01");
  await office.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(office.getByRole("alert").filter({ hasText: "Vergangenheit" })).toBeVisible();
  await expect(office.getByLabel("Überschrift")).toHaveValue(title);
  await expect(text).toHaveValue(/Fenster schließen$/);
  await expect(office.getByLabel("Oben anheften")).toBeChecked();
  await expires.fill("");
  await office.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(office).toHaveURL(/\/aushaenge$/);
  const list = office.getByRole("list", { name: "Angeheftete Aushänge" });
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
  await expect(article.locator("strong")).toContainText("Büro geschlossen");
  await expect(article.getByRole("listitem")).toHaveCount(2);
  await expect(article).not.toContainText("**");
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

  // Büro sieht als Anzahl, wie viele den Aushang gesehen haben (selbst und die Baustelle), keine Namen.
  await office.reload();
  const receipt = office
    .getByRole("article", { name: title })
    .getByText(/^Von \d+ von \d+ Personen gesehen$/);
  expect(Number(/^Von (\d+)/.exec((await receipt.textContent()) ?? "")?.[1])).toBeGreaterThanOrEqual(2);
  await expect(worker.getByText(/Personen gesehen/)).toHaveCount(0);

  // Büro ändert und löscht.
  const edit = office.getByRole("link", { name: `Bearbeiten: ${title}` });
  expect((await edit.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await edit.click();
  await office.getByLabel("Überschrift").fill(`${title} (geändert)`);
  await office.getByLabel("Alle erneut benachrichtigen").check();
  await office.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(office.getByRole("article", { name: `${title} (geändert)` })).toBeVisible();
  // Danach ist er für die anderen wieder neu.
  await worker.goto(`${base}/aushaenge`);
  await expect(worker.getByRole("article", { name: `${title} (geändert)` })).toContainText("Neu");
  await office.getByRole("link", { name: `Bearbeiten: ${title} (geändert)` }).click();
  await office.getByRole("button", { name: "Aushang löschen" }).click();
  await office.getByRole("button", { name: "Ja, löschen" }).click();
  await expect(office).toHaveURL(/\/aushaenge$/);
  await expect(office.getByRole("article", { name: `${title} (geändert)` })).toHaveCount(0);

  await officeContext.close();
  await workerContext.close();
});

test("Aushänge: angeheftete stehen als eigener Bereich oben, Karten einer Zeile sind gleich hoch", async ({
  newContext,
  baseURL,
}) => {
  const base = baseURL ?? "";
  const run = Date.now().toString(36);
  const context = await newContext();
  const office = await context.newPage();
  await office.setViewportSize({ width: 1440, height: 900 });
  await signInWithSession(context, office, "aoffice@example.test", base);

  const long = Array.from({ length: 8 }, (_, i) => `Zeile ${i + 1} zur neuen Lagerordnung.`).join("\n\n");
  const entries = [
    { title: `Fest kurz ${run}`, text: "Kurz.", pinned: true },
    { title: `Fest lang ${run}`, text: `## Lager\n\n${long}`, pinned: true },
    { title: `Lose ${run}`, text: "Ohne Anheften.", pinned: false },
  ];
  for (const entry of entries) {
    await office.goto(`${base}/aushaenge/neu`);
    await office.getByLabel("Überschrift").fill(entry.title);
    await office.getByRole("textbox", { name: "Text" }).fill(entry.text);
    if (entry.pinned) await office.getByLabel("Oben anheften").check();
    await office.getByRole("button", { name: "Aushang veröffentlichen" }).click();
    await expect(office).toHaveURL(/\/aushaenge$/);
  }

  const pinned = office.getByRole("region", { name: "Angeheftet" });
  const others = office.getByRole("region", { name: "Weitere Aushänge" });
  for (const entry of entries) {
    const [inside, outside] = entry.pinned ? [pinned, others] : [others, pinned];
    await expect(inside.getByRole("article", { name: entry.title })).toBeVisible();
    await expect(outside.getByRole("article", { name: entry.title })).toHaveCount(0);
  }
  expect((await pinned.boundingBox())?.y).toBeLessThan((await others.boundingBox())?.y ?? 0);
  // Überschriften im Text liegen unter der Überschrift des Aushangs.
  await expect(pinned.getByRole("heading", { level: 4, name: "Lager" }).first()).toBeVisible();

  // Kurz und lang nebeneinander (neueste zuerst): gleiche Höhe, keine Lücke.
  const cards = pinned.getByRole("article");
  const [first, second] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  expect(first?.y).toBe(second?.y);
  expect(first?.height).toBe(second?.height);

  // Aufräumen, damit andere Tests die Liste unverändert vorfinden.
  for (const entry of entries) {
    await office.getByRole("link", { name: `Bearbeiten: ${entry.title}` }).click();
    await office.getByRole("button", { name: "Aushang löschen" }).click();
    await office.getByRole("button", { name: "Ja, löschen" }).click();
    await expect(office).toHaveURL(/\/aushaenge$/);
    await expect(office.getByRole("article", { name: entry.title })).toHaveCount(0);
  }
  await context.close();
});
