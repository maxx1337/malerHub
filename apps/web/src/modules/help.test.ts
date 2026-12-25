import { describe, expect, it } from "vitest";
import { helpTopicsFor } from "./help";

const ALL = ["license-check", "reports", "announcements", "training"];
const ids = (role: "admin" | "office" | "management" | "worker", modules: readonly string[] = ALL) =>
  helpTopicsFor({ role }, modules).map((t) => t.id);

describe("helpTopicsFor", () => {
  it("Baustelle sieht keine Büro-Themen", () => {
    const worker = ids("worker");
    expect(worker).toContain("melden");
    expect(worker).toContain("fuehrerschein");
    expect(worker).not.toContain("meldungen-bearbeiten");
    expect(worker).not.toContain("fuehrerschein-pruefen");
    expect(worker).not.toContain("aushang-schreiben");
    expect(worker).toContain("unterweisung");
    expect(worker).not.toContain("unterweisung-verwalten");
    expect(worker).not.toContain("unterweisung-gespraech");
    expect(worker).not.toContain("einladen");
  });

  it("Büro sieht zusätzlich Bearbeiten, Prüfen, Schreiben und Einladen", () => {
    expect(ids("office")).toEqual(
      expect.arrayContaining([
        "meldungen-bearbeiten",
        "fuehrerschein-pruefen",
        "aushang-schreiben",
        "unterweisung-verwalten",
        "unterweisung-gespraech",
        "einladen",
      ]),
    );
    expect(ids("management")).not.toContain("meldungen-bearbeiten");
  });

  it("ausgeschaltete Module erscheinen nicht", () => {
    const none = ids("office", []);
    expect(none).not.toContain("melden");
    expect(none).not.toContain("fuehrerschein");
    expect(none).not.toContain("aushaenge");
    expect(none).toEqual(expect.arrayContaining(["suchen", "daten", "einladen"]));
  });

  it("Themen haben eindeutige IDs (Sprungmarken)", () => {
    const all = ids("admin");
    expect(new Set(all).size).toBe(all.length);
  });
});
