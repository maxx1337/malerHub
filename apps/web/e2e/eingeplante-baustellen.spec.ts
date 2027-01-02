import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type NewContext, type Page, test } from "./fixtures";
import { ownerSql, signInWithSession, waitForOfflineData } from "./helpers";

/**
 * Eingeplante Baustellen (ADR 0032, PR 2b): „Heute auf der Baustelle“, „Meine Woche“, Ansprechpartner,
 * Reiter Leistungen und Material mit „Fehlt“. Die Einteilung wird direkt in der Test-DB angelegt (in
 * Betrieb kommt sie per Import aus WinWorker). Ist `E2E_SHOTS` gesetzt, entstehen Bildschirmfotos.
 */

const TENANT = "(select id from tenants where slug = 'muster-maler')";
const today = "(now() at time zone 'Europe/Berlin')::date";
const link = (email: string, employee: string) =>
  `insert into employee_links (tenant_id, user_id, employee_external_id) select tenant_id, id, '${employee}' from users where lower(email) = '${email}'`;
const assignment = (id: string, site: string, employee: string, from: number, to: number) =>
  `insert into site_assignments (tenant_id, external_id, site_external_id, employee_external_id, start_date, end_date) values (${TENANT}, '${id}', '${site}', '${employee}', ${today} + ${from}, ${today} + ${to})`;

const CLEANUP = [
  "delete from site_assignments where left(external_id, 4) = 'e2e-'",
  "delete from site_contacts where left(external_id, 4) = 'e2e-'",
  "delete from site_items where left(external_id, 4) = 'e2e-'",
  "delete from site_materials where left(external_id, 4) = 'e2e-'",
  "delete from employee_links where left(employee_external_id, 4) = 'e2e-'",
];

test.beforeAll(() => {
  ownerSql(
    [
      ...CLEANUP,
      link("aworker2@example.test", "e2e-M2"),
      link("aoffice@example.test", "e2e-M3"),
      assignment("e2e-E1", "seed-S1", "e2e-M2", 0, 0),
      assignment("e2e-E2", "seed-S2", "e2e-M2", 2, 3),
      `insert into site_contacts (tenant_id, external_id, site_external_id, name, phone) values (${TENANT}, 'e2e-C1', 'seed-S1', 'Pat Beispiel', '0171 234 56-78')`,
      `insert into site_items (tenant_id, external_id, site_external_id, position, title, short_text, quantity, unit, sort_order) values (${TENANT}, 'e2e-L1', 'seed-S1', '01.1', 'Vorbereitung', 'Waende abdecken', 12.5, 'qm', 0), (${TENANT}, 'e2e-L2', 'seed-S1', '01.2', 'Vorbereitung', 'Untergrund grundieren', 40, 'qm', 1), (${TENANT}, 'e2e-L3', 'seed-S1', '02.1', 'Anstrich', 'Dispersion zweimal streichen', null, 'psch', 2)`,
      `insert into site_materials (tenant_id, external_id, site_external_id, name, quantity, unit) values (${TENANT}, 'e2e-T1', 'seed-S1', 'Abdeckvlies', 3, 'Rolle'), (${TENANT}, 'e2e-T2', 'seed-S1', 'Dispersionsfarbe weiss', 20, 'l')`,
    ].join("; "),
  );
});

test.afterAll(() => {
  ownerSql(CLEANUP.join("; "));
});

const SIZES = [
  { name: "412", width: 412, height: 915 },
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
];

async function shot(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const original = page.viewportSize();
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.screenshot({ path: join(dir, `${name}-${size.name}.png`), fullPage: true });
  }
  if (original) await page.setViewportSize(original);
}

async function openAs(newContext: NewContext, email: string, baseURL: string) {
  const context = await newContext();
  const page = await context.newPage();
  await signInWithSession(context, page, email, baseURL);
  return { context, page };
}

test("Eingeteilte Person: Heute, Meine Woche, Kontakt, Leistungen und Material melden", async ({
  newContext,
  baseURL,
}) => {
  const { context, page } = await openAs(newContext, "aworker2@example.test", baseURL ?? "");

  // Heute auf der Baustelle mit Adresse, Navigation und Meldung.
  const section = page.getByRole("region", { name: "Heute auf der Baustelle" });
  await expect(section.getByRole("heading", { name: "Heute auf der Baustelle" })).toBeVisible();
  await expect(section).toContainText("Treppenhaus streichen");
  await expect(section).toContainText("Musterweg 12");
  const navigation = section.getByRole("link", { name: "Navigation starten" });
  await expect(navigation).toHaveAttribute("href", /google\.com\/maps\/dir\/\?api=1&destination=Musterweg/);
  expect((await navigation.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await expect(section.getByRole("link", { name: "Meldung", exact: true })).toHaveAttribute(
    "href",
    /\/meldungen\/neu\?baustelle=/,
  );
  await shot(page, "heute-worker");

  // Meine Woche: heute oben, später die zweite Baustelle.
  await section.getByRole("link", { name: "Meine Woche" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Meine Woche" })).toBeVisible();
  const days = page.getByRole("heading", { level: 2 });
  await expect(days.first()).toHaveText(/^Heute, /);
  await expect(page.getByRole("list", { name: /^Heute, / })).toContainText("Treppenhaus streichen");
  // Zweitägige Einteilung steht an beiden Tagen.
  await expect(page.getByRole("link", { name: "Fassade Einfamilienhaus" })).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Baustellen", exact: true }).first()).toBeVisible();
  await shot(page, "woche-worker");

  // Baustellenseite: Ansprechpartner mit Telefonlink, Reiter Leistungen und Material.
  await page.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(page.getByRole("heading", { name: "Ansprechpartner" })).toBeVisible();
  const phone = page.getByRole("link", { name: /Anrufen/ });
  await expect(phone).toHaveAttribute("href", "tel:01712345678");
  expect((await phone.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await expect(page.getByRole("link", { name: "Navigation starten" })).toBeVisible();

  await page.getByRole("link", { name: /^Leistungen \(3\)/ }).click();
  const items = page.getByRole("region", { name: "Leistungen" });
  await expect(items.getByRole("heading", { name: "Vorbereitung" })).toBeVisible();
  await expect(items).toContainText("Waende abdecken");
  await expect(items).toContainText("12,5 qm");
  await expect(items.getByRole("heading", { name: "Anstrich" })).toBeVisible();
  await expect(items).not.toContainText("€");
  await shot(page, "baustelle-leistungen");

  await page.getByRole("link", { name: /^Material \(2\)/ }).click();
  await expect(page.getByRole("list", { name: "Material" })).toContainText("Dispersionsfarbe weiss");
  await shot(page, "baustelle-material");
  await page.getByRole("link", { name: "Fehlt melden: Abdeckvlies" }).click();
  await expect(page).toHaveURL(/\/meldungen\/neu\?baustelle=.*&art=material&text=Abdeckvlies/);
  await expect(page.getByRole("radio", { name: /Material fehlt/ })).toBeChecked();
  await expect(page.getByLabel("Was ist los?")).toHaveValue("Abdeckvlies");
  await expect(page.getByLabel("Baustelle")).not.toHaveValue("");
  await shot(page, "meldung-vorbefuellt");
  await context.close();
});

test("Neue Meldung: eingeplante Baustellen stehen oben, auch ohne Netz", async ({ newContext, baseURL }) => {
  const { context, page } = await openAs(newContext, "aworker2@example.test", baseURL ?? "");
  const groupsOf = (p: Page) =>
    p
      .getByLabel("Baustelle")
      .locator("optgroup")
      .evaluateAll((groups) =>
        groups.map((g) => [
          (g as HTMLOptGroupElement).label,
          ...Array.from(g.children, (o) => o.textContent?.trim()),
        ]),
      );
  const TODAY = "2026-041 – Treppenhaus streichen";
  const NEXT = "2026-042 – Fassade Einfamilienhaus";

  await page.goto("/meldungen");
  const select = page.getByLabel("Baustelle");
  await expect(select).toBeVisible();
  expect((await groupsOf(page)).slice(0, 2)).toEqual([
    ["Heute eingeplant", TODAY],
    ["Nächste Tage eingeplant", NEXT],
  ]);
  // Nur vorsortiert, nicht vorausgewählt.
  await expect(select).toHaveValue("");
  await shot(page, "meldung-eingeplant");
  await waitForOfflineData(page);

  await context.setOffline(true);
  await page.goto("/meldungen/neu");
  await expect(page.getByText("Wird gesendet als Wanda")).toBeVisible();
  expect((await groupsOf(page)).slice(0, 2)).toEqual([
    ["Heute eingeplant", TODAY],
    ["Nächste Tage eingeplant", NEXT],
  ]);

  // Am nächsten Tag ohne Netz: nicht mehr „heute“ behaupten.
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000);
  await page.clock.setFixedTime(tomorrow);
  await page.reload();
  await expect(page.getByText("Wird gesendet als Wanda")).toBeVisible();
  expect((await groupsOf(page))[0]).toEqual(["Zuletzt eingeplant", TODAY, NEXT]);
  await shot(page, "meldung-offline-folgetag");

  // Online geladene Seite bleibt über Nacht offen und wird ohne Netz wieder angesehen: ebenso.
  await context.setOffline(false);
  const open = await context.newPage();
  await open.goto("/meldungen");
  await expect(open.getByLabel("Baustelle")).toBeVisible();
  expect((await groupsOf(open))[0]).toEqual(["Heute eingeplant", TODAY]);
  await context.setOffline(true);
  await open.clock.setFixedTime(tomorrow);
  await expect(async () => {
    await open.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    expect((await groupsOf(open))[0]).toEqual(["Zuletzt eingeplant", TODAY, NEXT]);
  }).toPass({ timeout: 10_000 });
  await context.close();
});

test("Ohne Zuordnung: Hinweis unter Meine Woche, kein Kontakt ohne Einteilung", async ({
  newContext,
  baseURL,
}) => {
  const { context, page } = await openAs(newContext, "aworker1@example.test", baseURL ?? "");
  await expect(page.getByRole("heading", { name: "Heute auf der Baustelle" })).toHaveCount(0);
  await page.goto("/baustellen");
  await page.getByRole("link", { name: "Meine Woche" }).click();
  await expect(
    page.getByText("Ihr Konto ist noch keinem WinWorker-Mitarbeiter zugeordnet. Bitte im Büro melden."),
  ).toBeVisible();
  await shot(page, "woche-nicht-zugeordnet");

  // Neue Meldung ohne Einteilung: eine Liste ohne Gruppen.
  await page.goto("/meldungen");
  const select = page.getByLabel("Baustelle");
  await expect(select).toBeVisible();
  await expect(select.locator("option", { hasText: "Treppenhaus streichen" })).toHaveCount(1);
  await expect(select.locator("optgroup")).toHaveCount(0);
  await shot(page, "meldung-nicht-eingeplant");

  // Nicht eingeplant: weder Ansprechpartner noch Adresse, aber Leistungen und Material der Baustelle.
  await page.goto("/baustellen");
  await page.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(page.getByRole("heading", { name: "Ansprechpartner" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Navigation starten" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Leistungen \(3\)/ })).toBeVisible();
  await context.close();
});

test("Büro: Ansprechpartner immer sichtbar, Meine Woche ohne Einteilung zeigt leeren Zustand", async ({
  newContext,
  baseURL,
}) => {
  const { context, page } = await openAs(newContext, "aoffice@example.test", baseURL ?? "");
  await page.goto("/baustellen/meine");
  await expect(page.getByText("Keine Einteilung in den nächsten Tagen")).toBeVisible();
  await shot(page, "woche-leer");
  await page.goto("/baustellen");
  await page.getByLabel("Suchen (Nummer, Name, Ort, Straße)").fill("Treppenhaus");
  await page.getByRole("button", { name: "Suchen" }).click();
  await page.getByRole("link", { name: "Treppenhaus streichen" }).first().click();
  await expect(page.getByRole("heading", { name: "Ansprechpartner" })).toBeVisible();
  await expect(page.getByText("Pat Beispiel")).toBeVisible();
  await shot(page, "baustelle-buero");
  await context.close();
});
