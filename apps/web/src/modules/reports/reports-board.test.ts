import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import { reports, sites } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BOARD_DONE_DAYS, boardDoneSince, formatAge, formatAgo, formatSpan } from "./domain";
import { createReport, listReportBoard, REPORT_LIST_LIMIT, setReportStatus } from "./service";

const A = SEED.tenants.a.id;
const DAY = 24 * 60 * 60 * 1000;
let t: TestDatabase;
let site1 = "";
let site2 = "";
const ctx = (key: SeedUserKey) => seedContext(key);
const create = (text: string, values: Partial<Parameters<typeof createReport>[2]> = {}) =>
  createReport(t.app, ctx("aWorker1"), {
    kind: "material",
    text,
    siteId: null,
    idempotencyKey: randomUUID(),
    photo: null,
    ...values,
  });
const board = (filter: Parameters<typeof listReportBoard>[2] = {}) =>
  listReportBoard(t.app, ctx("aOffice"), filter);
const texts = (column: { items: { text: string }[] }) => column.items.map((r) => r.text).sort();
const idOf = async (text: string) => {
  const [row] = await t.owner.select({ id: reports.id }).from(reports).where(eq(reports.text, text));
  if (!row) throw new Error(`Meldung fehlt: ${text}`);
  return row.id;
};
const move = async (text: string, status: "in_progress" | "done") =>
  setReportStatus(t.app, ctx("aOffice"), { reportId: await idOf(text), status });

beforeAll(async () => {
  t = await createTestDatabase();
  const id = async (externalId: string) => {
    const [row] = await t.owner
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.tenantId, A), eq(sites.externalId, externalId)));
    if (!row) throw new Error("Seed-Baustelle fehlt");
    return row.id;
  };
  site1 = await id("seed-S1");
  site2 = await id("seed-S2");
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(reports);
});

describe("Tafel: Spalten", () => {
  it("ordnet Meldungen nach Status den Spalten zu, mit Anzahl", async () => {
    await create("offen eins");
    await create("offen zwei");
    await create("in arbeit");
    await create("erledigt");
    await move("in arbeit", "in_progress");
    await move("erledigt", "done");
    const b = await board();
    expect(texts(b.open)).toEqual(["offen eins", "offen zwei"]);
    expect(b.open.total).toBe(2);
    expect(texts(b.in_progress)).toEqual(["in arbeit"]);
    expect(b.in_progress.total).toBe(1);
    expect(texts(b.done)).toEqual(["erledigt"]);
    expect(b.done.total).toBe(1);
  });

  it("zeigt erledigte nur der letzten 7 Tage", async () => {
    await create("frisch erledigt");
    await create("knapp drin");
    await create("zu alt");
    for (const text of ["frisch erledigt", "knapp drin", "zu alt"]) await move(text, "done");
    const setDoneAt = (text: string, at: Date) =>
      t.owner.update(reports).set({ doneAt: at }).where(eq(reports.text, text));
    const now = new Date();
    await setDoneAt("knapp drin", new Date(now.getTime() - (BOARD_DONE_DAYS * DAY - 60_000)));
    await setDoneAt("zu alt", new Date(now.getTime() - (BOARD_DONE_DAYS * DAY + 60_000)));
    const b = await board();
    expect(texts(b.done)).toEqual(["frisch erledigt", "knapp drin"]);
    expect(b.done.total).toBe(2);
    expect(boardDoneSince(now).getTime()).toBe(now.getTime() - BOARD_DONE_DAYS * DAY);
  });

  it("Filter nach Art, Baustelle und Text gelten für alle Spalten", async () => {
    await create("Riss Flur", { kind: "defect", siteId: site1 });
    await create("Riss Bad", { kind: "defect", siteId: site2 });
    await create("Farbe fehlt", { siteId: site1 });
    await move("Riss Flur", "in_progress");
    await move("Riss Bad", "done");
    const kinds = await board({ kind: "defect" });
    expect(kinds.open.total + kinds.in_progress.total + kinds.done.total).toBe(2);
    expect(texts(kinds.open)).toEqual([]);
    const bySite = await board({ siteId: site1 });
    expect(texts(bySite.open)).toEqual(["Farbe fehlt"]);
    expect(texts(bySite.in_progress)).toEqual(["Riss Flur"]);
    expect(texts(bySite.done)).toEqual([]);
    const byText = await board({ q: "bad" });
    expect(texts(byText.done)).toEqual(["Riss Bad"]);
    expect(texts(byText.open)).toEqual([]);
    const combined = await board({ kind: "defect", siteId: site1, q: "riss" });
    expect(texts(combined.in_progress)).toEqual(["Riss Flur"]);
    expect(combined.open.total + combined.done.total).toBe(0);
  });

  it("begrenzt jede Spalte, die Anzahl bleibt vollständig", async () => {
    await t.owner.insert(reports).values(
      Array.from({ length: REPORT_LIST_LIMIT + 3 }, (_, i) => ({
        tenantId: A,
        createdBy: SEED.users.aWorker1.id,
        kind: "material" as const,
        text: `viele ${i}`,
        idempotencyKey: randomUUID(),
      })),
    );
    const b = await board();
    expect(b.open.items).toHaveLength(REPORT_LIST_LIMIT);
    expect(b.open.total).toBe(REPORT_LIST_LIMIT + 3);
  });

  it("enthält keine Angaben zur meldenden Person", async () => {
    await create("anonym");
    const [item] = (await board()).open.items;
    expect(item).toBeDefined();
    expect(item).not.toHaveProperty("reporterName");
    expect(item).not.toHaveProperty("createdBy");
  });

  it("Rolle ohne Recht wird abgewiesen, anderer Betrieb sieht nichts", async () => {
    await create("geheim");
    await expect(listReportBoard(t.app, ctx("aWorker1"), {})).rejects.toThrow(ForbiddenError);
    const other = await listReportBoard(t.app, ctx("bOffice"), {});
    expect(other.open.total + other.in_progress.total + other.done.total).toBe(0);
  });
});

describe("Zeitangaben", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const before = (ms: number) => new Date(now.getTime() - ms);
  it("Spanne in Stunden, Tagen, Wochen", () => {
    expect(formatSpan(before(10 * 60_000), now)).toBe("weniger als 1 Stunde");
    expect(formatSpan(before(60 * 60_000), now)).toBe("1 Stunde");
    expect(formatSpan(before(5 * 60 * 60_000), now)).toBe("5 Stunden");
    expect(formatSpan(before(DAY), now)).toBe("1 Tag");
    expect(formatSpan(before(3 * DAY), now)).toBe("3 Tagen");
    expect(formatSpan(before(14 * DAY), now)).toBe("2 Wochen");
    expect(formatSpan(new Date(now.getTime() + DAY), now)).toBe("weniger als 1 Stunde");
    expect(formatAge(before(3 * DAY), now)).toBe("seit 3 Tagen");
    expect(formatAgo(before(2 * DAY), now)).toBe("vor 2 Tagen");
  });
});
