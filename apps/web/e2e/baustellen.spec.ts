import { expect, test } from "@playwright/test";
import { signInWithInvite } from "./helpers";

test("Baustelle sieht aktive Baustellen ohne Kunden, Büro sucht mit Kunden und Abgeschlossenen", async ({
  browser,
  baseURL,
}) => {
  const worker = await browser.newContext();
  const workerPage = await worker.newPage();
  await signInWithInvite(worker, workerPage, "aworker1@example.test", baseURL ?? "");
  await workerPage
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("link", { name: "Baustellen" })
    .click();
  const workerList = workerPage.getByRole("list", { name: "Baustellen" });
  await expect(workerList.getByRole("listitem")).toHaveCount(2);
  await expect(workerList).toContainText("Treppenhaus streichen");
  // Ohne Straße/PLZ (mögliche Wohnadresse), nur der Ort.
  await expect(workerList).toContainText("Musterstadt");
  await expect(workerList).not.toContainText("Musterweg");
  await expect(workerList).not.toContainText("Kunde:");
  await expect(workerPage.getByLabel("Auch abgeschlossene zeigen")).toHaveCount(0);
  await worker.close();

  const office = await browser.newContext();
  const page = await office.newPage();
  await signInWithInvite(office, page, "aoffice@example.test", baseURL ?? "");
  await page.goto("/baustellen");
  await page.getByLabel("Suchen (Nummer, Name, Ort, Straße)").fill("beispielhausen");
  await page.getByRole("button", { name: "Suchen" }).click();
  const list = page.getByRole("list", { name: "Baustellen" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Fassade Einfamilienhaus");
  await expect(list).toContainText("Kunde: Erika Mustermann");
  await expect(list).toContainText("11.1.2027 bis 22.1.2027");

  await page.getByLabel("Suchen (Nummer, Name, Ort, Straße)").fill("");
  await page.getByLabel("Auch abgeschlossene zeigen").check();
  await page.getByRole("button", { name: "Suchen" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("listitem").last()).toContainText("Abgeschlossen");
  await office.close();
});
