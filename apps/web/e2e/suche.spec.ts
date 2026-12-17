import { expect, test } from "@playwright/test";
import { signInWithSession } from "./helpers";

test("Suche: Strg+K öffnet die Suche, Treffer führen zur Baustelle; Baustelle findet keine abgeschlossenen", async ({
  browser,
  baseURL,
}) => {
  const base = baseURL ?? "";
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInWithSession(context, page, "aoffice@example.test", base);

  // Erst nach dem Laden der Seite aktiv (Client-Komponente), daher wiederholen.
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(page).toHaveURL(/\/suche$/, { timeout: 1_000 });
  }).toPass();
  const field = page.getByLabel("Wonach suchen Sie?");
  await expect(field).toBeFocused();
  await field.fill("musterstadt");
  await field.press("Enter");
  const sitesHits = page.getByRole("list", { name: "Baustellen" });
  await expect(sitesHits.getByRole("link")).toHaveCount(2);
  await expect(sitesHits).toContainText("2026-017 – Büroräume tapezieren");

  // Zu kurz: Hinweis statt Treffer.
  await field.fill("m");
  await field.press("Enter");
  await expect(page.getByText("Bitte mindestens 2 Zeichen eingeben.")).toBeVisible();

  // Bereiche und Treffer-Link.
  await field.fill("treppenhaus");
  await field.press("Enter");
  await sitesHits.getByRole("link", { name: /2026-041/ }).click();
  await expect(page).toHaveURL(/\/baustellen\?q=2026-041&alle=1$/);
  await expect(page.getByRole("list", { name: "Baustellen" })).toContainText("Treppenhaus streichen");

  // Baustelle: über „Mehr“ erreichbar, nur aktive Baustellen.
  const workerContext = await browser.newContext();
  const worker = await workerContext.newPage();
  await signInWithSession(workerContext, worker, "aworker2@example.test", base);
  await worker
    .getByRole("navigation", { name: "Hauptnavigation" })
    .getByRole("button", { name: "Mehr" })
    .click();
  await worker.getByRole("dialog", { name: "Mehr" }).getByRole("link", { name: "Suchen" }).click();
  await expect(worker).toHaveURL(/\/suche$/);
  await worker.getByLabel("Wonach suchen Sie?").fill("musterstadt");
  await worker.getByRole("button", { name: "Suchen" }).click();
  await expect(worker.getByRole("list", { name: "Baustellen" }).getByRole("link")).toHaveCount(1);
  await expect(worker.getByText("Büroräume tapezieren")).toHaveCount(0);

  // Hilfe: nur passende Themen, aufklappbar.
  await worker.goto("/hilfe");
  const topics = worker.getByRole("list", { name: "Hilfethemen" });
  await expect(topics.getByText("Meldungen bearbeiten")).toHaveCount(0);
  await topics.getByText("Kein Netz auf der Baustelle?").click();
  await expect(topics.getByText(/wird automatisch gesendet/)).toBeVisible();
});
