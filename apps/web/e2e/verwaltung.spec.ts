import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures";
import { openMore, operatorImportKey, signInWithInvite } from "./helpers";

const customers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ externalId: `K${i}`, name: `Testkunde ${i}` }));

test("Admin: Person sperren und löschen, zurückgehaltenen Import verwerfen, Protokoll ansehen", async ({
  page,
  context,
  request,
  baseURL,
}) => {
  // Zurückgehaltener Import: erst 12, dann nur 2 Kunden.
  const headers = { authorization: `Bearer ${operatorImportKey()}` };
  for (const n of [12, 2]) {
    const res = await request.post("/api/import/winworker/v1", {
      headers,
      data: { runId: randomUUID(), entity: "customers", chunk: { index: 0, total: 1 }, rows: customers(n) },
    });
    expect(res.status()).toBe(200);
  }

  await signInWithInvite(context, page, "aadmin@example.test", baseURL ?? "");

  await (await openMore(page)).getByRole("link", { name: "WinWorker-Importe" }).click();
  const item = page.getByRole("listitem").filter({ hasText: "Kunden" });
  await expect(item).toContainText("Aktueller Stand: 12 Einträge");
  await expect(item).toContainText("nur 2 Einträgen");
  await expect(item).toContainText("10 Einträge weniger als bisher (-83,3 %)");
  // Was auf eine Entscheidung wartet, steht oben.
  await expect(page.getByRole("main").getByRole("listitem").first()).toContainText("Zurückgehalten");
  await item.getByRole("button", { name: "Verwerfen, bisherigen Stand behalten" }).click();
  // Rückfrage als Dialog (docs/design.md), nicht als Browser-Dialog.
  await page
    .getByRole("dialog", { name: "Neuen Stand für „Kunden“ verwerfen?" })
    .getByRole("button", { name: "Verwerfen", exact: true })
    .click();
  await expect(item.getByText("Zurückgehalten")).toHaveCount(0);
  await expect(item).toContainText("Aktueller Stand: 12 Einträge");

  await page.goto("/team");
  const name = `Testperson ${randomUUID().slice(0, 8)}`;
  await page.getByRole("button", { name: "Person hinzufügen" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await expect(page.getByText("Gespeichert. Jetzt können Sie einen Einladungslink erstellen.")).toBeVisible();
  await page.getByRole("button", { name: "Schließen" }).click();
  const person = page.getByRole("listitem").filter({ hasText: name });
  await person.getByRole("button", { name: `Weitere Aktionen für ${name}` }).click();
  await page
    .getByRole("dialog", { name: `Weitere Aktionen für ${name}` })
    .getByRole("button", { name: "Rolle ändern" })
    .click();
  const roleDialog = page.getByRole("dialog", { name: `Rolle von ${name}` });
  await roleDialog.getByLabel("Rolle").selectOption({ label: "Büro" });
  await roleDialog.getByRole("button", { name: "Rolle speichern" }).click();
  await expect(person).toContainText("Büro");
  await person.getByRole("button", { name: `Weitere Aktionen für ${name}` }).click();
  await page
    .getByRole("dialog", { name: `Weitere Aktionen für ${name}` })
    .getByRole("button", { name: "Sperren" })
    .click();
  await page
    .getByRole("dialog", { name: `${name} sperren?` })
    .getByRole("button", { name: "Sperren" })
    .click();
  await expect(person).toContainText("Gesperrt");
  await person.getByRole("button", { name: `Weitere Aktionen für ${name}` }).click();
  await page
    .getByRole("dialog", { name: `Weitere Aktionen für ${name}` })
    .getByRole("button", { name: "Endgültig löschen" })
    .click();
  await page
    .getByRole("dialog", { name: `${name} endgültig löschen?` })
    .getByRole("button", { name: "Endgültig löschen" })
    .click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toHaveCount(0);
  // Eigener Eintrag: nur der eigene Zugang, keine Verwaltung (nicht sich selbst sperren).
  await page.getByRole("button", { name: "Weitere Aktionen für Alex Admin" }).click();
  const own = page.getByRole("dialog", { name: "Weitere Aktionen für Alex Admin" });
  // Am Handy steht auch „Weiteres Gerät einladen“ im Menü (kürzere Liste).
  await expect(own.getByRole("listitem")).toHaveText([
    "Weiteres Gerät einladen",
    "Zugang zurücksetzen (Handy verloren)",
  ]);
  await page.keyboard.press("Escape");

  await page.goto("/");
  await (await openMore(page)).getByRole("link", { name: "Protokoll" }).click();
  await expect(page.getByText("Person (gelöschte Person) gelöscht").first()).toBeVisible();
  await expect(page.getByText("WinWorker-Import gelöscht").first()).toBeVisible();
  // Filter auch am Handy.
  await expect(page.getByRole("button", { name: "Filtern" })).toBeVisible();
  // Am Handy nach Tagen gruppiert.
  await expect(
    page.getByRole("heading", { level: 2, name: /^\p{L}+, \d{1,2}\. \p{L}+ \d{4}$/u }).first(),
  ).toBeVisible();
});
