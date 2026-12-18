import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { operatorImportKey, signInWithInvite } from "./helpers";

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
  page.on("dialog", (d) => d.accept());

  await page.getByRole("link", { name: "WinWorker-Importe" }).click();
  const item = page.getByRole("listitem").filter({ hasText: "Kunden" });
  await expect(item).toContainText("Aktueller Stand: 12 Einträge");
  await expect(item).toContainText("nur 2 Einträgen");
  await item.getByRole("button", { name: "Verwerfen, bisherigen Stand behalten" }).click();
  await expect(item.getByText("Zurückgehalten")).toHaveCount(0);
  await expect(item).toContainText("Aktueller Stand: 12 Einträge");

  await page.goto("/team");
  const name = `Testperson ${randomUUID().slice(0, 8)}`;
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  const person = page.getByRole("listitem").filter({ hasText: name });
  await person.getByRole("button", { name: `Aktionen für ${name}` }).click();
  await page
    .getByRole("dialog", { name: `Aktionen für ${name}` })
    .getByRole("button", { name: "Rolle ändern" })
    .click();
  const roleDialog = page.getByRole("dialog", { name: `Rolle von ${name}` });
  await roleDialog.getByLabel("Rolle").selectOption({ label: "Büro" });
  await roleDialog.getByRole("button", { name: "Rolle speichern" }).click();
  await expect(person).toContainText("Büro");
  await person.getByRole("button", { name: `Aktionen für ${name}` }).click();
  await page
    .getByRole("dialog", { name: `Aktionen für ${name}` })
    .getByRole("button", { name: "Sperren" })
    .click();
  await page
    .getByRole("dialog", { name: `${name} sperren?` })
    .getByRole("button", { name: "Sperren" })
    .click();
  await expect(person).toContainText("gesperrt");
  await person.getByRole("button", { name: `Aktionen für ${name}` }).click();
  await page
    .getByRole("dialog", { name: `Aktionen für ${name}` })
    .getByRole("button", { name: "Endgültig löschen" })
    .click();
  await page
    .getByRole("dialog", { name: `${name} endgültig löschen?` })
    .getByRole("button", { name: "Endgültig löschen" })
    .click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toHaveCount(0);
  // Eigener Eintrag: keine Verwaltung (nicht sich selbst sperren).
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "Alex Admin" })
      .getByRole("button", { name: /^Aktionen für / }),
  ).toHaveCount(0);

  await page.goto("/");
  await page.getByRole("link", { name: "Protokoll (wer hat was geändert)" }).click();
  await expect(page.getByText("Person (gelöschte Person) gelöscht").first()).toBeVisible();
  await expect(page.getByText("WinWorker-Import gelöscht").first()).toBeVisible();
});
