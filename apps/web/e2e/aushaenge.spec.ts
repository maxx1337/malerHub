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
