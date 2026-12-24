import { describe, expect, it } from "vitest";
import type { TopicItem } from "./content";
import type { TrainingRow } from "./queries";
import { filterCount, isOverviewFilter, searchRows, sortRecords, sortTopics, viewRows } from "./view";

const row = (extra: Partial<TrainingRow>): TrainingRow => ({
  assignmentId: "a",
  userId: "u",
  displayName: "Willi Werker",
  active: true,
  topicId: "t",
  title: "Leitern",
  hazardous: false,
  intervalMonths: 12,
  state: "learn",
  dueOn: "2027-01-10",
  overdue: false,
  openRecordId: null,
  talk: null,
  last: null,
  ...extra,
});
const last = (day: string, paperMissing = false) => ({
  id: day,
  signedAt: new Date(`${day}T10:00:00Z`),
  paperMissing,
});

const rows = [
  row({ displayName: "Willi Werker", state: "learn", overdue: true, dueOn: "2026-12-01" }),
  row({ displayName: "Änne Adler", state: "talk", dueOn: "2027-01-05" }),
  row({ displayName: "Bert Bauer", state: "done", title: "Lacke", last: last("2026-06-01", true) }),
  row({ displayName: "Gerd Gesperrt", state: "learn", overdue: true, active: false }),
];
const names = (list: TrainingRow[]) => list.map((r) => r.displayName.split(" ")[0]);

describe("Übersicht", () => {
  it("filtert; gesperrte Personen zählen nicht als offen oder überfällig", () => {
    expect(filterCount(rows, "alle")).toBe(4);
    expect(names(viewRows(rows, { filter: "offen" }))).toEqual(["Änne", "Willi"]);
    expect(names(viewRows(rows, { filter: "ueberfaellig" }))).toEqual(["Willi"]);
    expect(names(viewRows(rows, { filter: "gespraech" }))).toEqual(["Änne"]);
    expect(names(viewRows(rows, { filter: "papier" }))).toEqual(["Bert"]);
    expect(isOverviewFilter("papier")).toBe(true);
    expect(isOverviewFilter("toString")).toBe(false);
  });

  it("sucht jedes Wort in Name oder Thema, ohne Groß- und Kleinschreibung", () => {
    expect(names(searchRows(rows, "bert LACKE"))).toEqual(["Bert"]);
    expect(searchRows(rows, "bert leitern")).toEqual([]);
    expect(searchRows(rows, "  ")).toHaveLength(4);
  });

  it("sortiert Umlaute deutsch, Überfällige zuerst, Termine nach Datum", () => {
    expect(names(viewRows(rows, { filter: "alle", sort: "name" }))).toEqual([
      "Änne",
      "Bert",
      "Gerd",
      "Willi",
    ]);
    expect(names(viewRows(rows, { filter: "alle", sort: "stand" })).at(-1)).toBe("Bert");
    expect(names(viewRows(rows, { filter: "alle", sort: "termin" }))[0]).toBe("Willi");
    expect(names(viewRows(rows, { filter: "alle", sort: "zuletzt", descending: true }))[0]).toBe("Bert");
  });
});

it("Nachweise: neueste zuerst, gleiche Namen nach Datum", () => {
  const record = (displayName: string, day: string) => ({
    id: day,
    displayName,
    title: "Leitern",
    signedAt: new Date(`${day}T10:00:00Z`),
    paperMissing: false,
    cancelled: false,
  });
  const list = [record("Willi", "2025-01-01"), record("Änne", "2026-01-01"), record("Willi", "2026-06-01")];
  const ids = (sort: "name" | "datum", descending: boolean) =>
    sortRecords(list, { sort, descending }).map((r) => r.id);
  expect(ids("datum", true)).toEqual(["2026-06-01", "2026-01-01", "2025-01-01"]);
  expect(ids("name", false)).toEqual(["2026-01-01", "2026-06-01", "2025-01-01"]);
});

it("Themen: archivierte bleiben in jeder Richtung unten", () => {
  const topic = (title: string, extra: Partial<TopicItem> = {}): TopicItem => ({
    id: title,
    title,
    hazardous: false,
    intervalMonths: 12,
    archived: false,
    publishedAt: new Date(),
    hasDraft: false,
    people: 0,
    ...extra,
  });
  const list = [topic("B", { people: 3 }), topic("Alt", { archived: true, people: 9 }), topic("Ä")];
  const order = (sort: "thema" | "personen", descending: boolean) =>
    sortTopics(list, { sort, descending }).map((t) => t.title);
  expect(order("thema", false)).toEqual(["Ä", "B", "Alt"]);
  expect(order("thema", true)).toEqual(["B", "Ä", "Alt"]);
  expect(order("personen", true)).toEqual(["B", "Ä", "Alt"]);
});
