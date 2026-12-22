import { expect, test } from "./fixtures";
import { signInWithSession } from "./helpers";

test("Baustelle sieht aktive Baustellen ohne Kunden, Büro sucht mit Kunden und Abgeschlossenen", async ({
  newContext,
  baseURL,
}) => {
  const worker = await newContext();
  const workerPage = await worker.newPage();
  await signInWithSession(worker, workerPage, "aworker1@example.test", baseURL ?? "");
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
  // Die ganze Karte führt zur Baustelle, nicht nur der Name (Handschuhe).
  const card = workerList.getByRole("listitem").filter({ hasText: "Treppenhaus streichen" });
  const box = await card.boundingBox();
  await card.click({ position: { x: (box?.width ?? 100) - 20, y: (box?.height ?? 40) - 12 } });
  await expect(workerPage.getByRole("heading", { level: 1, name: /Treppenhaus streichen/ })).toBeVisible();
  await worker.close();

  const office = await newContext();
  const page = await office.newPage();
  await signInWithSession(office, page, "aoffice@example.test", baseURL ?? "");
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

test("Baustellenseite: Reiter Meldungen und Fotos, Navigation nur mit sichtbarer Adresse", async ({
  newContext,
  baseURL,
}) => {
  const office = await newContext();
  const page = await office.newPage();
  await signInWithSession(office, page, "aoffice@example.test", baseURL ?? "");
  await page.goto("/baustellen");
  await page.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(page.getByRole("heading", { name: /Treppenhaus streichen/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Navigation starten" })).toHaveAttribute(
    "href",
    /google\.com\/maps\/dir\/\?api=1&destination=/,
  );
  await expect(page.getByRole("link", { name: "Meldung zu dieser Baustelle" })).toBeVisible();
  await page.getByRole("link", { name: /^Fotos \(/ }).click();
  await expect(page).toHaveURL(/ansicht=fotos/);
  await office.close();

  // Baustelle: nur Ort, keine Straße, daher keine Navigation.
  const worker = await newContext();
  const workerPage = await worker.newPage();
  await signInWithSession(worker, workerPage, "aworker1@example.test", baseURL ?? "");
  await workerPage.goto("/baustellen");
  await workerPage.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(workerPage.getByRole("link", { name: "Navigation starten" })).toHaveCount(0);
  await expect(workerPage.getByText("bekommen Sie vom Büro")).toBeVisible();
  await worker.close();
});
