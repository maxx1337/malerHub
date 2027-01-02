import { expect, test } from "./fixtures";
import { openMore, signInWithSession } from "./helpers";

test("App-Rahmen: unter 1024 px nur Bottom-Navigation mit Mehr, darüber Seitenleiste", async ({
  page,
  context,
  baseURL,
}) => {
  // Test-Sitzung statt Einladung: die Einladungs-Schnittstelle hat eine Grenze von 10 je 5 Minuten.
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");
  const bottom = page.getByRole("navigation", { name: "Hauptnavigation" });
  const sidebar = page.getByRole("complementary");
  const sheet = page.getByRole("dialog", { name: "Mehr" });

  // Handy bis kurz vor 1024 px: genau eine Navigation mit 5 Zielen, keine obere Leiste, kein Menü.
  for (const width of [390, 412, 820, 1023]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await expect(bottom).toBeVisible();
    await expect(sidebar).toBeHidden();
    await expect(page.getByRole("banner")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Menü öffnen" })).toHaveCount(0);
    await expect(bottom.getByRole("listitem")).toHaveText([
      "Heute",
      "Baustellen",
      "Meldungen",
      "Aushänge",
      "Mehr",
    ]);
    await expect(bottom.getByRole("link", { name: "Heute" })).toHaveAttribute("aria-current", "page");
    // Beschriftungen nicht abgeschnitten, nichts scrollt seitlich.
    const cut = await bottom.evaluate((nav) =>
      [...nav.querySelectorAll("a, button")]
        .filter((e) => e.scrollWidth > e.clientWidth)
        .map((e) => e.textContent),
    );
    expect(cut).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 412, height: 800 });
  await page.goto("/");
  // Skelett und Seite stehen beim Nachladen kurz beide im DOM.
  await expect(page.getByText("Wird geladen …")).toHaveCount(0);
  expect((await page.locator("main").boundingBox())?.width ?? 0).toBeLessThanOrEqual(448);
  // Die Seite beginnt mit der Überschrift.
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(title?.y ?? 99).toBeLessThan(32);

  // „Mehr“: alle übrigen Bereiche, Name und Abmelden; Escape gibt den Fokus zurück.
  await openMore(page);
  await expect(sheet.getByRole("link")).toHaveText([
    "Führerscheinkontrolle",
    "Unterweisungen",
    "Team",
    "WinWorker-Importe",
    "Protokoll",
    "Rechte",
    "Erscheinungsbild",
    "Suchen",
    "Hilfe",
    "Mein Konto",
    "Dieses Gerät",
  ]);
  await expect(sheet.getByText("Alex Admin")).toBeVisible();
  // Abmelden liegt nicht in „Mehr“, sondern unter „Mein Konto“.
  await expect(sheet.getByRole("button", { name: "Abmelden" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(bottom.getByRole("button", { name: "Mehr" })).toBeFocused();
  // Auswahl schließt das Blatt, navigiert und ist danach markiert.
  await openMore(page);
  await sheet.getByRole("link", { name: "Protokoll" }).click();
  await expect(page).toHaveURL(/\/verwaltung\/protokoll$/);
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Wird geladen …")).toHaveCount(0);
  await openMore(page);
  await expect(sheet.getByRole("link", { name: "Protokoll" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // Ab 1024 px: Seitenleiste mit Gruppen statt Bottom-Navigation.
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(bottom).toBeHidden();
  await expect(sidebar.getByText("MalerHub", { exact: true })).toBeVisible();
  await expect(sidebar.getByText("Verwaltung", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await sidebar.getByRole("link", { name: "Baustellen" }).click();
  await expect(page).toHaveURL(/\/baustellen$/);
  await expect(sidebar.getByRole("link", { name: "Baustellen" })).toHaveAttribute("aria-current", "page");
  await expect(sidebar.getByRole("link", { name: "Heute" })).not.toHaveAttribute("aria-current", "page");
  expect((await sidebar.boundingBox())?.width ?? 0).toBeGreaterThan(200);
  expect((await page.locator("main").boundingBox())?.width ?? 0).toBeGreaterThan(600);

  // Benutzerprofil unten: Konto, Gerät und Abmelden. Erst wenn die Seite das Skelett ersetzt hat: Beide
  // bringen ihren eigenen Rahmen mit, ein vorher geöffnetes Menü schließt sich beim Wechsel.
  await expect(page.getByRole("searchbox", { name: /Suchen/ })).toBeVisible();
  const profile = sidebar.getByRole("button", { name: "Benutzerprofil: Alex Admin" });
  await expect(profile).toBeInViewport();
  await profile.click();
  const menu = page.getByRole("dialog", { name: "Alex Admin" });
  await expect(menu.getByRole("button", { name: "Abmelden" })).toBeInViewport();
  await expect(menu.getByRole("link", { name: "Dieses Gerät" })).toBeVisible();
  await menu.getByRole("link", { name: "Mein Konto" }).click();
  await expect(page).toHaveURL(/\/konto$/);
  await expect(menu).toBeHidden();

  // Einklappen bleibt nach dem Neuladen erhalten (Cookie, Server rendert gleich richtig).
  await sidebar.getByRole("button", { name: "Seitenleiste einklappen" }).click();
  await page.reload();
  expect((await sidebar.boundingBox())?.width ?? 0).toBeLessThan(120);
  await sidebar.getByRole("button", { name: "Seitenleiste ausklappen" }).click();

  // Zurück auf Handy-Breite: Seitenleiste weg, Bottom-Navigation da.
  await page.setViewportSize({ width: 412, height: 800 });
  await expect(sidebar).toBeHidden();
  await expect(bottom).toBeVisible();
});

test("Baustelle: Navigation zeigt nur berechtigte Bereiche", async ({ page, context, baseURL }) => {
  await signInWithSession(context, page, "aworker1@example.test", baseURL ?? "");
  const sheet = await openMore(page);
  await expect(sheet.getByRole("link")).toHaveText([
    "Führerscheinkontrolle",
    "Unterweisungen",
    "Suchen",
    "Hilfe",
    "Mein Konto",
    "Dieses Gerät",
  ]);
  await expect(sheet.getByText("Verwaltung")).toHaveCount(0);
});

test("Seitenleiste: lange Einträge brechen nur zwischen Wörtern um", async ({ page, context, baseURL }) => {
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");
  const sidebar = page.getByRole("complementary");
  /** Sichtbare Zeilen je Eintrag, getrennt anhand der Höhe jedes Zeichens. */
  const lines = () =>
    sidebar.evaluate((aside) =>
      [...aside.querySelectorAll("nav a > span")].map((span) => {
        const text = span.firstChild as Text;
        const rows = new Map<number, string>();
        const range = document.createRange();
        for (let i = 0; i < text.length; i++) {
          if (text.data[i] === "\u00ad") continue;
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          // Das Zeichen nach dem Trennzeichen meldet auch den Trennstrich am Zeilenende: das letzte Rechteck zählt.
          const top = Math.round([...range.getClientRects()].at(-1)?.top ?? 0);
          rows.set(top, (rows.get(top) ?? "") + text.data[i]);
        }
        return [...rows.values()].join("|");
      }),
    );

  // Am Rechner nimmt die Bildlaufleiste der Navigation (bis 17 px) Platz weg, im Testbrowser nicht:
  // deshalb einmal ohne und einmal mit abgezogener Breite.
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 768 });
    for (const path of ["/", "/baustellen", "/fuehrerschein"]) {
      await page.goto(path);
      await expect(page.getByText("Wird geladen …")).toHaveCount(0);
      await expect(sidebar.getByRole("link", { name: "Führerscheinkontrolle" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(await lines(), `${path} bei ${width} px`).toContain("Führerscheinkontrolle");

      await page.addStyleTag({ content: "aside nav { padding-right: calc(0.25rem + 17px) !important; }" });
      const narrow = await lines();
      expect(narrow, `${path} bei ${width} px mit Bildlaufleiste`).toContain("Führerschein|kontrolle");
      expect(narrow.filter((l) => l.includes("|"))).toEqual(["Führerschein|kontrolle"]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);
    }
  }
});

test("Büro am Rechner: Baustellen und Protokoll als Tabelle, am Handy nur Karten", async ({
  page,
  context,
  baseURL,
}) => {
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");

  // Handy: Tabelle ist ausgeblendet, die Kartenliste bleibt.
  await page.goto("/baustellen");
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Baustellen" })).toBeVisible();

  // Desktop: Tabelle mit sortierbaren Spalten, Kartenliste weg.
  await page.setViewportSize({ width: 1280, height: 800 });
  const table = page.getByRole("table", { name: "Baustellen (Tabelle)" });
  await expect(table).toBeVisible();
  await expect(page.getByRole("list", { name: "Baustellen" })).toBeHidden();
  await table.getByRole("link", { name: "Bezeichnung" }).click();
  await expect(page).toHaveURL(/sort=name$/);
  await expect(table.getByRole("columnheader", { name: /Bezeichnung/ })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await table.getByRole("link", { name: "Bezeichnung" }).click();
  await expect(page).toHaveURL(/sort=name&ab=1$/);
  await expect(table.getByRole("columnheader", { name: /Bezeichnung/ })).toHaveAttribute(
    "aria-sort",
    "descending",
  );

  // Protokoll: Tabelle und Filter nach Aktion.
  await page.goto("/verwaltung/protokoll");
  const audit = page.getByRole("table", { name: "Protokoll (Tabelle)" });
  await expect(audit).toBeVisible();
  await page.getByLabel("Aktion").selectOption("view");
  await expect(page).toHaveURL(/aktion=view/);
  await expect(audit.getByRole("cell", { name: "angesehen" }).first()).toBeVisible();
  await expect(audit.getByRole("cell", { name: "gelöscht" })).toHaveCount(0);

  // Ungültige Filterwerte (auch Namen aus dem Objekt-Prototyp) werden ignoriert, kein Fehler.
  const bad = await page.goto("/verwaltung/protokoll?aktion=constructor&bereich=toString");
  expect(bad?.status()).toBe(200);
  await expect(audit).toBeVisible();
});
