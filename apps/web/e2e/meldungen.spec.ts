import { type Browser, expect, type Page, test } from "@playwright/test";
import { signIn } from "./helpers";
import { currentPhone } from "./phones";

/**
 * Meldungen auf Android und iPhone (simuliert): Baustelle meldet mit Foto und ohne Netz (Outbox) →
 * Büro sieht die Meldung mit Foto (signierte URL) und erledigt sie. Fotos nur auf Android (simulierte
 * Kamera gibt es nur in Chromium), ohne Foto auf beiden. Nur erfundene Seed-Personen.
 */
async function newPhone(browser: Browser, baseURL: string, email: string, ip: string): Promise<Page> {
  // Eigene Test-IP je Handy (wie hinter Caddy): Das Anmelde-Limit je IP (10 Einladungen in 5 min)
  // bleibt so für die übrigen E2E-Tests frei.
  const context = await browser.newContext({
    ...currentPhone(),
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": ip },
  });
  if (context.browser()?.browserType().name() === "chromium") await context.grantPermissions(["camera"]);
  const page = await context.newPage();
  await signIn(context, page, email, baseURL);
  return page;
}

test("Meldungen: Baustelle meldet (mit Foto, auch offline), Büro sieht und erledigt", {
  tag: "@kamera",
}, async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";

  // 1. Baustelle meldet einen Mangel mit Foto zur Baustelle.
  const worker = await newPhone(browser, base, "aworker2@example.test", "192.0.2.10");
  await worker
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("link", { name: "Meldungen" })
    .click();
  // Baustelle landet im Formular, nicht in der Büro-Liste.
  await expect(worker).toHaveURL(/\/meldungen$/);
  await expect(worker.locator('input[type="file"]')).toHaveCount(0); // keine Galerie
  // Nur aktive Baustellen zur Auswahl.
  const site = worker.getByLabel("Baustelle");
  await expect(site.locator("option", { hasText: "Büroräume tapezieren" })).toHaveCount(0);
  await worker.getByRole("radio", { name: /Mangel/ }).check();
  await site.selectOption({ label: "2026-041 – Treppenhaus streichen" });
  await worker.getByLabel("Was ist los?").fill("Wand im 2. OG ist noch feucht");
  await worker.getByRole("button", { name: "Foto hinzufügen" }).click();
  await worker.getByRole("button", { name: "Kamera öffnen" }).click();
  await worker.getByRole("button", { name: "Foto aufnehmen" }).click();
  await worker.getByRole("button", { name: "Foto verwenden" }).click();
  await expect(worker.getByRole("img", { name: "Foto zur Meldung" })).toBeVisible();
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  const mine = worker.getByRole("list", { name: "Meine Meldungen" });
  await expect(mine.getByRole("listitem").filter({ hasText: "Wand im 2. OG" })).toContainText(
    "Baustelle 2026-041",
    { timeout: 30_000 },
  );

  // 2. Ohne Netz: Meldung wartet auf dem Handy und kommt später an.
  await worker.context().setOffline(true);
  await worker.getByRole("radio", { name: /Material fehlt/ }).check();
  await worker.getByLabel("Was ist los?").fill("Abdeckvlies fehlt");
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(worker.getByText("1 Meldung wartet")).toBeVisible();
  await worker.context().setOffline(false);
  await worker.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(mine.getByRole("listitem").filter({ hasText: "Abdeckvlies fehlt" })).toContainText(
    "Ohne Baustelle",
    { timeout: 30_000 },
  );
  // Büro-Liste: für die Baustelle nur der Hinweis, keine Meldungen anderer.
  await worker.goto("/meldungen/alle");
  await expect(worker.getByText("keine Berechtigung")).toBeVisible();
  await expect(worker.getByText("Wand im 2. OG")).toHaveCount(0);
  await worker.getByRole("link", { name: "Zur Startseite" }).click();
  await expect(worker.getByText("Hallo")).toBeVisible();
  await worker.goto("/meldungen");

  // 3. Büro sieht beide Meldungen, das Foto nur über eine signierte URL.
  const office = await newPhone(browser, base, "aoffice@example.test", "192.0.2.11");
  // Startseite „Heute“ zeigt die offenen Meldungen als Aufgabe und führt direkt in die Liste.
  const task = office.getByRole("list", { name: "Heute" }).getByRole("link", { name: /offene Meldung/ });
  await expect(task).toContainText("neu seit dem letzten Ansehen");
  await task.click();
  await expect(office).toHaveURL(/\/meldungen\/alle$/);
  const card = office
    .getByRole("list", { name: "Offene Meldungen" })
    .getByRole("listitem")
    .filter({ hasText: "Wand im 2. OG" });
  await expect(card).toContainText("Gemeldet von: Wanda Werkerin");
  const img = card.getByRole("img", { name: "Foto zur Meldung: Mangel" });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  const photoUrl = (await img.getAttribute("src")) ?? "";
  expect(photoUrl).toMatch(/^\/api\/meldungen\/fotos\/[0-9a-f-]{36}\?exp=\d+&sig=/);
  expect((await office.request.get(photoUrl.split("?")[0] ?? "")).status()).toBe(403);

  // 4. Büro erledigt die Meldung; die Baustelle sieht den Stand.
  await card.getByRole("button", { name: "Erledigt" }).click();
  await expect(card).toHaveCount(0);
  await office.getByRole("link", { name: "Erledigt" }).click();
  await expect(
    office
      .getByRole("list", { name: "Erledigte Meldungen" })
      .getByRole("listitem")
      .filter({ hasText: "Wand im 2. OG" }),
  ).toBeVisible();
  await worker.reload();
  await expect(mine.getByRole("listitem").filter({ hasText: "Wand im 2. OG" })).toContainText("Erledigt am");
});

test("Meldungen ohne Foto: Baustelle meldet (auch offline), Büro sieht jede genau einmal", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const run = `${test.info().project.name} ${Date.now()}`;

  // 1. Online ohne Foto, mit Baustelle.
  const worker = await newPhone(browser, base, "aworker1@example.test", "192.0.2.12");
  await worker
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("link", { name: "Meldungen" })
    .click();
  await worker.getByRole("radio", { name: /Mangel/ }).check();
  await worker.getByLabel("Baustelle").selectOption({ label: "2026-041 – Treppenhaus streichen" });
  await worker.getByLabel("Was ist los?").fill(`Fensterbank beschädigt (${run})`);
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  const mine = worker.getByRole("list", { name: "Meine Meldungen" });
  await expect(mine.getByRole("listitem").filter({ hasText: "Fensterbank beschädigt" })).toContainText(
    "Baustelle 2026-041",
    { timeout: 30_000 },
  );

  // 2. Ohne Netz: wartet in der Outbox und kommt online genau einmal an.
  await worker.context().setOffline(true);
  await worker.getByRole("radio", { name: /Material fehlt/ }).check();
  await worker.getByLabel("Was ist los?").fill(`Spachtel fehlt (${run})`);
  await worker.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(worker.getByText("1 Meldung wartet")).toBeVisible();
  await worker.context().setOffline(false);
  await worker.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(worker.getByText("1 Meldung wartet")).toHaveCount(0, { timeout: 30_000 });
  await worker.reload();
  await expect(mine.getByRole("listitem").filter({ hasText: `Spachtel fehlt (${run})` })).toHaveCount(1);

  // 3. Büro sieht beide Meldungen genau einmal.
  const office = await newPhone(browser, base, "aoffice@example.test", "192.0.2.13");
  await office.goto("/meldungen/alle");
  const open = office.getByRole("list", { name: "Offene Meldungen" }).getByRole("listitem");
  await expect(open.filter({ hasText: `Fensterbank beschädigt (${run})` })).toHaveCount(1);
  await expect(open.filter({ hasText: `Spachtel fehlt (${run})` })).toHaveCount(1);

  // 4. Büro erledigt mit Antwort; die Baustelle sieht die Antwort bei ihrer Meldung.
  const card = open.filter({ hasText: `Fensterbank beschädigt (${run})` });
  await card.getByLabel("Antwort an die Baustelle (freiwillig)").fill("Tischler kommt Donnerstag.");
  await card.getByRole("button", { name: "Erledigt" }).click();
  await expect(card).toHaveCount(0);
  await worker.reload();
  await expect(
    mine.getByRole("listitem").filter({ hasText: `Fensterbank beschädigt (${run})` }),
  ).toContainText("Antwort vom Büro");
  await expect(
    mine.getByRole("listitem").filter({ hasText: `Fensterbank beschädigt (${run})` }),
  ).toContainText("Tischler kommt Donnerstag.");
});
