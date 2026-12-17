import { describe, expect, it } from "vitest";
import { needsAttention, viewOverview } from "./overview-view";
import type { OverviewRow } from "./service";

const row = (
  name: string,
  over: Partial<OverviewRow> = {},
  expires?: string,
  checked?: string,
): OverviewRow => ({
  userId: name,
  displayName: name,
  active: true,
  requiredClasses: ["B"],
  state: "approved",
  openCheckId: null,
  openSince: null,
  latestApproved:
    expires || checked
      ? ({
          licenseExpiresOn: expires ?? null,
          checkedOn: checked ?? "2026-01-01",
        } as OverviewRow["latestApproved"])
      : null,
  expiresSoon: false,
  missingClasses: [],
  ...over,
});

const rows = [
  row("Zora", {}, "2030-01-01", "2026-03-01"),
  row("Anna", { expiresSoon: true }, "2027-01-01", "2026-05-01"),
  row("Bert", { state: "none" }),
  row("Carl", { state: "submitted" }, "2028-01-01", "2026-04-01"),
  row("Dora", {}, undefined, "2026-02-01"),
];

describe("Führerschein-Übersicht: Ansicht", () => {
  it("Handlungsbedarf: nicht geprüft, läuft bald ab oder Klassen fehlen", () => {
    expect(rows.filter(needsAttention).map((r) => r.displayName)).toEqual(["Anna", "Bert", "Carl"]);
    expect(needsAttention(row("X", { missingClasses: ["C"] }, "2030-01-01"))).toBe(true);
    expect(viewOverview(rows, { filter: "handeln" }).map((r) => r.displayName)).toEqual([
      "Anna",
      "Bert",
      "Carl",
    ]);
  });

  it("Standard: nach Name", () => {
    expect(viewOverview(rows, {}).map((r) => r.displayName)).toEqual([
      "Anna",
      "Bert",
      "Carl",
      "Dora",
      "Zora",
    ]);
  });

  it("Gültig bis: früheste zuerst, unbefristet und nie geprüft am Ende; absteigend dreht um", () => {
    expect(viewOverview(rows, { sort: "gueltig" }).map((r) => r.displayName)).toEqual([
      "Anna",
      "Carl",
      "Zora",
      "Bert",
      "Dora",
    ]);
    expect(viewOverview(rows, { sort: "gueltig", descending: true }).map((r) => r.displayName)).toEqual([
      "Zora",
      "Carl",
      "Anna",
      "Bert",
      "Dora",
    ]);
  });

  it("Stand: Dringendes zuerst (überfällig, keine Kontrolle, offen, abgelehnt, eingereicht, geprüft)", () => {
    const states = [
      row("A"),
      row("B", { state: "submitted" }),
      row("C", { state: "overdue" }),
      row("D", { state: "none" }),
      row("E", { state: "rejected" }),
      row("F", { state: "open" }),
    ];
    expect(viewOverview(states, { sort: "stand" }).map((r) => r.displayName)).toEqual([
      "C",
      "D",
      "F",
      "E",
      "B",
      "A",
    ]);
    expect(viewOverview(states, { sort: "stand", descending: true }).map((r) => r.displayName)[0]).toBe("A");
  });

  it("Nötige Klassen: nach Klassenliste, bei Gleichstand nach Name", () => {
    const classes = [
      row("Zora", { requiredClasses: ["B"] }),
      row("Anna", { requiredClasses: ["C", "CE"] }),
      row("Bert", { requiredClasses: ["B", "BE"] }),
      row("Carl", { requiredClasses: ["B"] }),
    ];
    expect(viewOverview(classes, { sort: "klassen" }).map((r) => r.displayName)).toEqual([
      "Carl",
      "Zora",
      "Bert",
      "Anna",
    ]);
  });

  it("Zuletzt geprüft: älteste zuerst", () => {
    expect(viewOverview(rows, { sort: "geprueft" }).map((r) => r.displayName)).toEqual([
      "Dora",
      "Zora",
      "Carl",
      "Anna",
      "Bert",
    ]);
  });
});
