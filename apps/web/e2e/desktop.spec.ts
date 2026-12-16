import { expect, test } from "@playwright/test";
import { signInWithSession } from "./helpers";

test("Büro am Rechner: Seitenleiste, breiter Inhalt; am Handy keine Seitenleiste", async ({
  page,
  context,
  baseURL,
}) => {
  // Test-Sitzung statt Einladung: die Einladungs-Schnittstelle hat eine Grenze von 10 je 5 Minuten.
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");

  // Handy: keine Seitenleiste, schmale Spalte.
  await expect(page.getByRole("navigation", { name: "Bereiche" })).toHaveCount(1);
  const phoneWidth = (await page.locator("main").boundingBox())?.width ?? 0;
  expect(phoneWidth).toBeLessThanOrEqual(448);

  // Desktop: Seitenleiste mit allen Bereichen, Inhalt breiter.
  await page.setViewportSize({ width: 1280, height: 800 });
  const sidebar = page.getByRole("complementary");
  await expect(sidebar).toBeVisible();
  await sidebar.getByRole("link", { name: "Baustellen" }).click();
  await expect(page).toHaveURL(/\/baustellen$/);
  await expect(sidebar.getByRole("link", { name: "Baustellen" })).toHaveAttribute("aria-current", "page");
  await expect(sidebar.getByRole("link", { name: "Start" })).not.toHaveAttribute("aria-current", "page");
  const deskWidth = (await page.locator("main").boundingBox())?.width ?? 0;
  expect(deskWidth).toBeGreaterThan(600);

  // Zurück auf Handy-Breite: Seitenleiste weg.
  await page.setViewportSize({ width: 412, height: 800 });
  await expect(sidebar).toBeHidden();
});
