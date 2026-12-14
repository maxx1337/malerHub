import { expect, test } from "@playwright/test";

test("ohne Anmeldung führt die Startseite zur Anmeldung", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/anmelden$/);
  await expect(page.getByRole("heading", { name: "Anmelden" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
});

test("Health-Check erreicht die Datenbank", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok", db: "ok" });
});

test("Sicherheits-Header sind gesetzt", async ({ request }) => {
  const res = await request.get("/anmelden");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("Microsoft-Anmeldung: Kürzel aus dem Link, Hinweis wenn nicht eingerichtet", async ({ page }) => {
  await page.goto("/anmelden?betrieb=muster-maler");
  await expect(page.getByLabel("Betrieb (Kürzel)")).toHaveValue("muster-maler");
  await page.getByRole("button", { name: "Mit Microsoft anmelden" }).click();
  await expect(page.getByText("keine Microsoft-Anmeldung eingerichtet")).toBeVisible();
});

test("Fehler aus der Microsoft-Rückleitung wird verständlich angezeigt", async ({ page }) => {
  await page.goto("/anmelden?fehler=kein-zugang");
  await expect(page.getByText("keinem Zugang zugeordnet")).toBeVisible();
});
