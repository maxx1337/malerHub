import { describe, expect, it } from "vitest";
import { readSort, sortLink } from "./table-sort";

const COLUMNS = ["name", "ort"] as const;

describe("Tabellensortierung über die URL", () => {
  it("liest nur erlaubte Spalten, Richtung über `ab=1`", () => {
    expect(readSort({ sort: "ort", ab: "1" }, COLUMNS)).toEqual({ sort: "ort", descending: true });
    expect(readSort({ sort: "kaputt" }, COLUMNS)).toEqual({ sort: undefined, descending: false });
    expect(readSort({ sort: ["name", "ort"] }, COLUMNS)).toEqual({ sort: undefined, descending: false });
    expect(readSort({}, COLUMNS)).toEqual({ sort: undefined, descending: false });
  });

  it("neue Spalte aufsteigend, gleiche Spalte erneut dreht die Richtung", () => {
    const keep = { q: "treppe" };
    expect(sortLink("/x", keep, { sort: undefined, descending: false }, "name")).toEqual({
      href: "/x?q=treppe&sort=name",
      direction: null,
    });
    expect(sortLink("/x", keep, { sort: "name", descending: false }, "name")).toEqual({
      href: "/x?q=treppe&sort=name&ab=1",
      direction: "asc",
    });
    expect(sortLink("/x", keep, { sort: "name", descending: true }, "name")).toEqual({
      href: "/x?q=treppe&sort=name",
      direction: "desc",
    });
    expect(sortLink("/x", {}, { sort: "name", descending: true }, "ort").direction).toBeNull();
  });

  it("lässt leere Werte weg (z. B. Seite zurücksetzen)", () => {
    expect(
      sortLink("/x", { seite: undefined, a: "" }, { sort: undefined, descending: false }, "ort").href,
    ).toBe("/x?sort=ort");
  });

  it("Standard-Sortierung: Spalte zeigt Richtung ohne `sort` in der URL", () => {
    const state = readSort({}, COLUMNS, { sort: "ort", descending: true });
    expect(state).toEqual({ sort: "ort", descending: true });
    expect(sortLink("/x", {}, state, "ort")).toEqual({ href: "/x?sort=ort", direction: "desc" });
  });
});
