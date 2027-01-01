import { expect, type Page, test } from "./fixtures";
import { hydrated, ownerSql, signInWithSession } from "./helpers";

/**
 * Team: gleiche Regeln und Aktionen in allen Layouts (docs/design.md). Die Personen entstehen direkt in der
 * Test-DB, damit jeder Zustand vorkommt: ohne Zugang, mit Zugang, gesperrt, mit und ohne WinWorker-Vorschlag.
 */
const TENANT = "(select id from tenants where slug = 'muster-maler')";
const OHNE = "Tessa Ohnezugang-Langerdoppelname";
const MIT = "Timo Mitzugang";
const GESPERRT = "Tarek Gesperrt";
const NEU = "Tina Neuangelegt";
const names = [OHNE, MIT, GESPERRT, NEU].map((n) => `'${n}'`).join(", ");

const person = (name: string, status = "active") =>
  `insert into users (tenant_id, role_key, display_name, status) values (${TENANT}, 'worker', '${name}', '${status}')`;
const employee = (id: string, name: string) =>
  `insert into employees (tenant_id, external_id, first_name, last_name) values (${TENANT}, '${id}', '${name.split(" ")[0]}', '${name.split(" ")[1]}')`;
const CLEANUP = [
  `delete from users where display_name in (${names})`,
  "delete from employees where left(external_id, 9) = 'e2e-team-'",
];

test.beforeEach(() => {
  ownerSql(
    [
      ...CLEANUP,
      person(OHNE),
      person(MIT),
      person(GESPERRT, "disabled"),
      employee("e2e-team-1", OHNE),
      employee("e2e-team-2", GESPERRT),
      `insert into passkeys (tenant_id, user_id, public_key, credential_id, counter, device_type, backed_up) select tenant_id, id, 'x', 'e2e-team', 0, 'singleDevice', false from users where display_name = '${MIT}'`,
    ].join("; "),
  );
});
test.afterAll(() => ownerSql(CLEANUP.join("; ")));

const list = (page: Page) => page.getByRole("list", { name: "Personen im Team" });
const row = (page: Page, name: string) => list(page).getByRole("listitem").filter({ hasText: name });
const menuButton = (page: Page, name: string) =>
  row(page, name).getByRole("button", { name: `Weitere Aktionen für ${name}` });

const SIZES = [
  { width: 320, height: 700, layout: "handy" },
  { width: 390, height: 844, layout: "handy" },
  { width: 768, height: 1024, layout: "tablet" },
  { width: 844, height: 390, layout: "tablet" },
  // 1024 px: neben der Seitenleiste weniger als 960 px, daher noch die Karte mit zwei Bereichen.
  { width: 1024, height: 768, layout: "tablet" },
  { width: 1440, height: 900, layout: "desktop" },
] as const;

test("Team: Zustände und Aktionen je Person in allen Layouts", async ({ page, context, baseURL }) => {
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");
  await page.goto("/team");

  for (const size of SIZES) {
    await test.step(`${size.width} px`, async () => {
      await page.setViewportSize(size);

      const ohne = row(page, OHNE);
      await expect(ohne).toContainText("Noch kein Zugang");
      await expect(ohne.getByRole("button", { name: "Einladungslink erstellen" })).toBeVisible();
      await expect(ohne.getByText("Vorschlag vorhanden")).toBeVisible();

      const mit = row(page, MIT);
      await expect(mit).toContainText("Zugang eingerichtet");
      // Am Handy steht „Weiteres Gerät einladen“ im Menü, damit die Liste kurz bleibt.
      await expect(mit.getByRole("button", { name: "Weiteres Gerät einladen" })).toBeVisible({
        visible: size.layout !== "handy",
      });
      if (size.layout === "handy") {
        await menuButton(page, MIT).click();
        await expect(page.getByRole("button", { name: "Weiteres Gerät einladen" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("button", { name: "Weiteres Gerät einladen" })).toHaveCount(0);
      }
      await expect(mit.getByText("Vorschlag vorhanden")).toHaveCount(0);

      // Sperre und Zugang sind zwei Angaben; keine Einladung, aber Zuordnung und Menü.
      const gesperrt = row(page, GESPERRT);
      await expect(gesperrt.getByText("Gesperrt", { exact: true }).filter({ visible: true })).toHaveCount(1);
      await expect(gesperrt.getByText("Noch kein Zugang").filter({ visible: true })).toHaveCount(1);
      await expect(gesperrt.getByRole("button", { name: /einladen|Einladungslink/ })).toHaveCount(0);
      await expect(gesperrt.getByRole("button", { name: "WinWorker-Mitarbeiter zuordnen" })).toBeVisible();
      await expect(menuButton(page, GESPERRT)).toBeVisible();

      // Büro verwaltet keine Admins: Status ja, Aktionen und WinWorker nein.
      const admin = row(page, "Alex Admin");
      // Die Zeile „Zugang“ entfällt am Handy, der Status steht unter der Rolle.
      await expect(admin.getByRole("heading", { name: "Zugang" })).toBeVisible({
        visible: size.layout !== "handy",
      });
      await expect(admin.getByRole("button")).toHaveCount(0);
      await expect(admin.getByText("WinWorker")).toHaveCount(0);

      // Lage der Bereiche: untereinander, nebeneinander mit Kopf darüber, oder eine Zeile.
      const box = async (locator: ReturnType<Page["locator"]>) => {
        const b = await locator.boundingBox();
        if (!b) throw new Error("nicht sichtbar");
        return b;
      };
      const name = await box(ohne.getByRole("heading", { name: OHNE }));
      const zugang = await box(ohne.getByRole("button", { name: "Einladungslink erstellen" }));
      const winworker = await box(ohne.getByRole("button", { name: "WinWorker-Mitarbeiter zuordnen" }));
      const menu = await box(menuButton(page, OHNE));
      expect(name.x + name.width, "Name unter dem Menüknopf").toBeLessThanOrEqual(menu.x);
      if (size.layout === "handy") {
        const status = await box(ohne.getByText("Noch kein Zugang").filter({ visible: true }));
        expect(status.y, "Status unter dem Namen").toBeGreaterThan(name.y + name.height);
        expect(status.y + status.height, "Status über dem Knopf").toBeLessThan(zugang.y);
        expect(status.x, "Status in der Textspalte").toBeGreaterThan(zugang.x + 40);
        expect(winworker.y).toBeGreaterThan(zugang.y + zugang.height);
        expect(Math.abs(winworker.width - zugang.width)).toBeLessThan(2);
      } else {
        expect(winworker.x).toBeGreaterThan(zugang.x + zugang.width);
      }
      if (size.layout === "tablet") {
        expect(Math.abs(winworker.y + winworker.height - zugang.y - zugang.height)).toBeLessThan(2);
        expect(name.y + name.height).toBeLessThan(zugang.y);
      }
      if (size.layout === "desktop") expect(menu.x).toBeGreaterThan(winworker.x + winworker.width);

      const problems = await page.evaluate(() => {
        const found: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) found.push("Seite scrollt waagerecht");
        for (const el of document.querySelectorAll("main button, main input, main select, header button")) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.width < 44 || r.height < 44))
            found.push(`${el.getAttribute("aria-label") ?? el.textContent}: ${r.width} x ${r.height}`);
        }
        return found;
      });
      expect(problems).toEqual([]);
    });
  }
});

test("Team: Menü per Tastatur, Zurücksetzen nur nach Rückfrage, danach neuer Link", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/team");

  const trigger = menuButton(page, MIT);
  // Per Tastatur ankommen: nur dann zeigt der Browser Fokusrahmen und Tooltip.
  await trigger.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  await expect(page.getByText("Weitere Aktionen", { exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  const reset = page.getByRole("menuitem", { name: "Zugang zurücksetzen (Handy verloren)" });
  await expect(reset).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Rolle ändern" })).toBeVisible();
  await expect(page.getByRole("menu").getByRole("separator")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // Eigene Person: bisher ohne „Weitere Aktionen“; ohne Zugang gibt es nichts im Menü.
  await expect(row(page, "Bea Büro").getByRole("button", { name: /^Weitere Aktionen/ })).toHaveCount(
    (await row(page, "Bea Büro").getByText("Zugang eingerichtet").count()) > 0 ? 1 : 0,
  );

  // Abbrechen ändert nichts.
  const confirm = page.getByRole("dialog", { name: "Zugang zurücksetzen?" });
  await trigger.click();
  await reset.click();
  await confirm.getByRole("button", { name: "Abbrechen" }).click();
  await expect(confirm).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(row(page, MIT)).toContainText("Zugang eingerichtet");

  await trigger.click();
  await reset.click();
  await confirm.getByRole("button", { name: "Zugang zurücksetzen" }).click();
  await expect(row(page, MIT)).toContainText("Zugang entfernt.");
  await expect(row(page, MIT)).toContainText("Noch kein Zugang");
  await row(page, MIT).getByRole("button", { name: "Einladungslink erstellen" }).click();
  await expect(row(page, MIT).getByRole("region", { name: `Einladung für ${MIT}` })).toBeFocused();
  await expect(row(page, MIT).getByTestId("invite-url")).toHaveValue(/\/einladung#/);
});

test("Team: WinWorker-Vorschlag wird erst mit Speichern zugeordnet (Handy)", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/team");
  const ohne = row(page, OHNE);
  await ohne.getByRole("button", { name: "WinWorker-Mitarbeiter zuordnen" }).click();
  const dialog = page.getByRole("dialog", { name: `WinWorker-Mitarbeiter für ${OHNE}` });
  await expect(dialog.getByLabel("Mitarbeiter")).toHaveValue("e2e-team-1");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(ohne).toContainText("Keinem WinWorker-Mitarbeiter zugeordnet");

  await ohne.getByRole("button", { name: "WinWorker-Mitarbeiter zuordnen" }).click();
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(ohne).toContainText(`Zugeordnet: ${OHNE}`);
  await expect(ohne.getByText("Vorschlag vorhanden")).toHaveCount(0);
  // Zugeordnet: am Handy wird über das Menü geändert.
  await expect(ohne.getByRole("button", { name: "Zuordnung ändern" })).toBeHidden();
  await ohne.getByRole("button", { name: /^Weitere Aktionen für/ }).click();
  await page.getByRole("button", { name: "WinWorker-Zuordnung ändern" }).click();
  await expect(page.getByRole("dialog").getByRole("combobox", { name: "Mitarbeiter" })).toHaveValue(/.+/);
});

test("Team: Person hinzufügen mit Fehlern am Feld, Eingaben bleiben", async ({ page, context, baseURL }) => {
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/team");

  // Das Formular steht im Dialog, nicht mehr unter der Liste.
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveCount(0);
  await page.getByRole("button", { name: "Person hinzufügen" }).click();
  await expect(page.getByRole("dialog", { name: "Person hinzufügen" })).toBeVisible();
  const name = page.getByRole("textbox", { name: "Name" });
  const email = page.getByRole("textbox", { name: "E-Mail (optional)" });
  const role = page.getByRole("combobox", { name: "Rolle" });
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
  await expect(role).toHaveValue("worker");

  // Fehler am Feld, Fokus auf dem ersten.
  await name.fill("T");
  await email.fill("keine-adresse");
  const save = page.getByRole("button", { name: "Hinzufügen", exact: true });
  await save.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(/mindestens 2 Zeichen/);
  await expect(email).toHaveAccessibleDescription(/gültige E-Mail-Adresse.*Nur nötig/);

  // Schon vergebene Adresse: Fehler kommt vom Server, alle Eingaben bleiben, auch nach Drehen des Geräts.
  await name.fill(NEU);
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await role.selectOption({ label: "Büro" });
  await email.fill("AADMIN@example.test");
  await save.click();
  await expect(email).toHaveAccessibleDescription(/schon vergeben/);
  await expect(email).toBeFocused();
  for (const size of [
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await expect(name).toHaveValue(NEU);
    await expect(role).toHaveValue("office");
    await expect(email).toHaveValue("AADMIN@example.test");
  }

  // Ohne E-Mail geht es; ein Doppelklick legt nur eine Person an, danach ist das Formular leer.
  await email.fill("");
  await save.dblclick();
  await expect(page.getByText("Gespeichert. Jetzt können Sie einen Einladungslink erstellen.")).toBeVisible();
  await expect(name).toHaveValue("");
  await expect(role).toHaveValue("worker");
  await page.getByRole("button", { name: "Schließen" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Person hinzufügen" })).toBeFocused();
  await expect(row(page, NEU)).toHaveCount(1);
  await expect(row(page, NEU)).toContainText("Büro");
});

test("Team: suchen, nach Rolle filtern, Person öffnen und zur selben Liste zurück", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");
  await page.goto("/team");
  await page.getByRole("searchbox", { name: "Person suchen" }).fill("mitzugang");
  await page.getByRole("button", { name: "Suchen", exact: true }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("link", { name: /^Baustelle \(1\)/ }).click();
  await expect(page).toHaveURL(/q=mitzugang&rolle=worker/);
  await hydrated(page);
  await row(page, MIT).getByRole("link", { name: MIT }).click();
  await expect(page.getByRole("heading", { name: MIT, level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Weiteres Gerät einladen" })).toBeVisible();
  await page.getByRole("link", { name: "Team", exact: true }).click();
  await expect(page).toHaveURL(/q=mitzugang&rolle=worker/);

  // Vom Team zu den Rechten derselben Person (nur Admin).
  await row(page, MIT).getByRole("link", { name: MIT }).click();
  await page.getByRole("link", { name: "Rechte ansehen" }).click();
  await expect(page.getByRole("region", { name: "Gewählte Person" })).toContainText(MIT);

  // Niemand gefunden: Weg zurück zu allen.
  await page.goto("/team?q=gibtesnicht");
  await expect(page.getByText("Niemand gefunden")).toBeVisible();
  await page.getByRole("link", { name: "Alle anzeigen" }).click();
  await expect(row(page, MIT)).toBeVisible();
});
