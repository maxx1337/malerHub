import { describe, expect, it } from "vitest";
import {
  addDays,
  berlinToday,
  dayHeading,
  formatQuantity,
  groupByDay,
  groupByTitle,
  missingMaterialHref,
  navigationUrl,
  telHref,
} from "./site-plan";

describe("Tage", () => {
  it("berlinToday nimmt deutsche Zeit (kurz nach Mitternacht)", () => {
    expect(berlinToday(new Date("2027-01-10T23:30:00Z"))).toBe("2027-01-11");
    expect(berlinToday(new Date("2027-07-10T21:59:00Z"))).toBe("2027-07-10");
  });
  it("addDays über Monats- und Jahreswechsel", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
  it("dayHeading: Heute, Morgen, sonst Wochentag", () => {
    expect(dayHeading("2026-12-21", "2026-12-21")).toBe("Heute, Montag 21. Dezember");
    expect(dayHeading("2026-12-22", "2026-12-21")).toBe("Morgen, Dienstag 22. Dezember");
    expect(dayHeading("2026-12-23", "2026-12-21")).toBe("Mittwoch 23. Dezember");
  });
});

describe("groupByDay", () => {
  const range = { from: "2026-12-21", to: "2026-12-27" };
  it("zeigt heute immer, sonst nur Tage mit Einteilung, mehrtägig an jedem Tag", () => {
    const groups = groupByDay(
      [
        { id: "a", startDate: "2026-12-22", endDate: "2026-12-23" },
        { id: "b", startDate: "2026-12-23", endDate: "2026-12-23" },
      ],
      range,
    );
    expect(groups.map((g) => [g.day, g.items.map((i) => i.id)])).toEqual([
      ["2026-12-21", []],
      ["2026-12-22", ["a"]],
      ["2026-12-23", ["a", "b"]],
    ]);
  });
  it("Einteilung, die vor dem Zeitraum beginnt, zählt ab heute", () => {
    const groups = groupByDay([{ startDate: "2026-12-18", endDate: "2026-12-21" }], range);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items).toHaveLength(1);
  });
});

describe("Links", () => {
  it("navigationUrl nur mit Straße", () => {
    expect(navigationUrl({ street: null, postalCode: "12345", city: "Musterstadt" })).toBeNull();
    expect(navigationUrl({ street: "Musterweg 1", postalCode: "12345", city: "Musterstadt" })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=Musterweg%201%2C%2012345%20Musterstadt",
    );
  });
  it("telHref entfernt Zeichen außer Ziffern und führendem Plus", () => {
    expect(telHref("+49 (0)171 / 123 45-67")).toBe("tel:+4901711234567");
    expect(telHref("0711 123456")).toBe("tel:0711123456");
    expect(telHref("n/a")).toBeNull();
  });
  it("missingMaterialHref kodiert den Artikel", () => {
    expect(missingMaterialHref("abc", "Dispersion weiß & matt")).toBe(
      "/meldungen/neu?baustelle=abc&art=material&text=Dispersion+wei%C3%9F+%26+matt",
    );
  });
});

describe("Leistungen", () => {
  it("formatQuantity", () => {
    expect(formatQuantity(12.5, "m²")).toBe("12,5 m²");
    expect(formatQuantity(3, null)).toBe("3");
    expect(formatQuantity(null, "psch")).toBe("psch");
    expect(formatQuantity(null, null)).toBeNull();
    expect(formatQuantity(1234.567, "m")).toBe("1.234,57 m");
  });
  it("groupByTitle behält die Reihenfolge und fasst aufeinanderfolgende Titel zusammen", () => {
    const groups = groupByTitle([
      { title: "Flur", n: 1 },
      { title: "Flur", n: 2 },
      { title: null, n: 3 },
      { title: "Bad", n: 4 },
    ]);
    expect(groups.map((g) => [g.title, g.items.map((i) => i.n)])).toEqual([
      ["Flur", [1, 2]],
      [null, [3]],
      ["Bad", [4]],
    ]);
  });
});
