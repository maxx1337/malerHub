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
  const csp = h["content-security-policy"] ?? "";
  expect(csp).toContain("frame-ancestors 'none'");
  const script = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
  expect(script).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
  expect(script).not.toContain("unsafe-inline");
  const again = await request.get("/anmelden");
  expect(again.headers()["content-security-policy"]).not.toBe(csp);
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("CSP blockiert nichts: keine Verstöße, Seite wird interaktiv", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("Content Security Policy")) violations.push(m.text());
  });
  for (const path of ["/anmelden", "/gibt-es-nicht", "/meldungen/neu"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(violations).toEqual([]);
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

test("unbekannte Seite: deutscher Hinweis mit Weg zur Startseite", async ({ page }) => {
  const res = await page.goto("/gibt-es-nicht");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Seite nicht gefunden" })).toBeVisible();
  await page.getByRole("link", { name: "Zur Startseite" }).click();
  await expect(page).toHaveURL(/\/anmelden$/);
});

test("ungültiger Einladungslink führt zur Anmeldung", async ({ page }) => {
  // Ohne Token: keine Anfrage an die Einladungs-Schnittstelle (deren Limit brauchen andere Tests).
  await page.goto("/einladung");
  await expect(page.getByText("ungültig oder abgelaufen")).toBeVisible();
  await page.getByRole("link", { name: "Zur Anmeldung" }).click();
  await expect(page.getByRole("heading", { name: "Anmelden" })).toBeVisible();
});
