import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type BrandSource, toBrand } from "@/lib/brand";
import { BrandHeader, SidebarBrand } from "./brand-mark";
import { HomeScreen } from "./install-guide-art";

const source: BrandSource = {
  publicId: "p",
  displayName: "Farbkiebitz Malerbetrieb",
  shortName: "Farbkiebitz",
  iconBackground: "#ffffff",
  accentColor: null,
  iconVersion: "i",
  logoVersion: "l",
  logoWidth: 800,
  logoHeight: 200,
};
const nameOnly = { ...source, iconVersion: null, logoVersion: null, logoWidth: null, logoHeight: null };
const sidebar = (row: BrandSource | null, collapsed: boolean) =>
  renderToStaticMarkup(createElement(SidebarBrand, { brand: toBrand(row), collapsed }));

describe("Seitenleiste", () => {
  it("ohne eigene Angaben wie bisher", () => {
    expect(sidebar(null, false)).toContain("lucide-paint-roller");
    expect(sidebar(null, false)).toContain("MalerHub");
  });

  it("offen mit breitem Logo auf heller Fläche, eingeklappt nur das Symbol", () => {
    expect(sidebar(source, false)).toContain("/api/branding/p/l/logo.png");
    expect(sidebar(source, false)).toContain("bg-logo");
    expect(sidebar(source, true)).toContain("/api/branding/p/i/icon-192.png");
    expect(sidebar(source, true)).not.toContain("logo.png");
  });

  it("nur Symbol: Symbol und Kurzname", () => {
    const html = sidebar({ ...source, logoVersion: null }, false);
    expect(html).toContain("icon-192.png");
    expect(html).toContain(">Farbkiebitz</span>");
  });

  it("ohne beides: Kurzname bzw. Initialen, kein MalerHub-Zeichen", () => {
    expect(sidebar(nameOnly, false)).toContain("Farbkiebitz");
    expect(sidebar(nameOnly, true)).toContain(">Fa</span>");
    expect(sidebar(nameOnly, false)).not.toContain("paint-roller");
  });
});

describe("Anmeldung und Einladung", () => {
  const header = (row: BrandSource | null) =>
    renderToStaticMarkup(createElement(BrandHeader, { brand: toBrand(row) }));

  it("Logo und Anzeigename, ohne eigene Angaben nichts", () => {
    expect(header(source)).toContain("logo.png");
    expect(header(source)).toContain("Farbkiebitz Malerbetrieb");
    expect(header(null)).toBe("");
  });
});

it("Installationshilfe zeigt Name und Symbol der App", () => {
  const app = { name: "Farbkiebitz", icon: "/api/branding/p/i/icon-192.png" };
  const html = renderToStaticMarkup(createElement(HomeScreen, { app }));
  expect(html).toContain("Farbkiebitz");
  expect(html).toContain(`href="${app.icon}"`);
  expect(html).not.toContain("MalerHub");
});
