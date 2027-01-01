import { describe, expect, it } from "vitest";
import {
  attentionReasons,
  chipState,
  issueLabel,
  needsAttention,
  stateReason,
  viewOverview,
} from "./overview-view";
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

  it("Gründe am Namen: fehlende Klassen und Ablaufdatum, konkret statt allgemein", () => {
    const day = "2026-12-20";
    expect(
      attentionReasons(row("Laura", { requiredClasses: ["B", "BE"], missingClasses: ["BE"] }), day),
    ).toEqual(["Klasse BE fehlt"]);
    expect(attentionReasons(row("X", { missingClasses: ["BE", "C"] }), day)).toEqual([
      "Klassen BE, C fehlen",
    ]);
    expect(attentionReasons(row("Lena", { expiresSoon: true }, "2027-01-14"), day)).toEqual([
      "Läuft am 14.01.2027 ab",
    ]);
    expect(attentionReasons(row("Alt", { expiresSoon: true }, "2026-12-01"), day)).toEqual([
      "Abgelaufen am 01.12.2026",
    ]);
    expect(
      attentionReasons(row("Beides", { expiresSoon: true, missingClasses: ["C"] }, "2027-01-14"), day),
    ).toEqual(["Klasse C fehlt", "Läuft am 14.01.2027 ab"]);
    expect(attentionReasons(row("Ok", {}, "2030-01-01"), day)).toEqual([]);
  });

  it("Grund zum Stand: nie geprüft, seit wann Fotos fehlen, neue Kontrolle nach früherer Prüfung", () => {
    const since = new Date("2026-12-08T09:00:00Z");
    expect(stateReason(row("Bert", { state: "none" }))).toBe("Noch nie geprüft");
    expect(stateReason(row("Anna", { state: "overdue", openSince: since }))).toBe(
      "Fotos fehlen seit 08.12.2026",
    );
    expect(stateReason(row("Murat", { state: "open", openSince: since }))).toBe(
      "Fotos fehlen seit 08.12.2026",
    );
    expect(stateReason(row("Willi", { state: "open", openSince: since }, undefined, "2026-06-05"))).toBe(
      "Neue Kontrolle fällig, Fotos fehlen seit 08.12.2026",
    );
    expect(stateReason(row("Tim", { state: "submitted", openSince: since }))).toBeNull();
    expect(stateReason(row("Piotr", { state: "rejected", openSince: since }))).toBeNull();
    expect(stateReason(row("Ok"))).toBeNull();
  });

  it("Plakette: abgelaufener Führerschein heißt „abgelaufen“, nicht „geprüft“", () => {
    const day = "2026-12-20";
    expect(chipState(row("Alt", {}, "2026-12-19"), day)).toBe("expired");
    expect(chipState(row("Heute", {}, "2026-12-20"), day)).toBe("approved");
    expect(chipState(row("Unbefristet", {}, undefined, "2026-01-01"), day)).toBe("approved");
    // Läuft schon eine neue Kontrolle, zeigt die Plakette deren Stand.
    expect(chipState(row("Neu", { state: "submitted" }, "2026-12-19"), day)).toBe("submitted");
  });
});

describe("issueLabel", () => {
  it("nennt das Problem statt „Geprüft“, fehlende Klassen zuerst", () => {
    expect(issueLabel({ missingClasses: [], expiresSoon: false })).toBeUndefined();
    expect(issueLabel({ missingClasses: ["BE"], expiresSoon: true })).toBe("Klasse fehlt");
    expect(issueLabel({ missingClasses: ["BE", "C1"], expiresSoon: false })).toBe("Klassen fehlen");
    expect(issueLabel({ missingClasses: [], expiresSoon: true })).toBe("Läuft bald ab");
  });
});
