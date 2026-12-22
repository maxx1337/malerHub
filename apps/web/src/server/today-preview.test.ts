import { randomUUID } from "node:crypto";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAnnouncement } from "@/modules/announcements/service";
import { openReportCount, reportStatusOf } from "@/modules/reports/office-view";
import { createReport, listReports, setReportStatus, siteOptions } from "@/modules/reports/service";
import { TODAY_PREVIEW, todayLabel } from "@/modules/today";
import { todayTasks } from "./today";

/** Vorschau auf „Heute“ und Hilfsabfragen der Büro-Liste: wer was sieht, ohne Namen und Texte. */
let t: TestDatabase;
const ctx = (key: SeedUserKey) => seedContext(key);
const entries = async (key: SeedUserKey, modules: string[]) =>
  (await todayTasks(t.app, ctx(key), modules))[0]?.entries ?? [];

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

async function report(key: SeedUserKey, text: string, siteId: string | null = null) {
  await createReport(t.app, ctx(key), {
    kind: "defect",
    text,
    siteId,
    idempotencyKey: randomUUID(),
    photo: null,
  });
}

describe("Vorschau Meldungen", () => {
  it("Büro sieht die neuesten mit Art und Baustelle, Baustelle nur eigene", async () => {
    const [site] = await siteOptions(t.app, ctx("aWorker1"));
    for (let i = 0; i < TODAY_PREVIEW; i++) await report("aWorker2", `Geheimer Text ${i}`);
    await report("aWorker1", "Geheimer Text mit Baustelle", site?.id ?? null);

    const office = await entries("aOffice", ["reports"]);
    expect(office).toHaveLength(TODAY_PREVIEW);
    expect(office[0]).toMatchObject({ title: "Mangel", report: "defect" });
    expect(office[0]?.detail).toBe(site?.label.replace(" – ", " · "));
    expect(office[0]?.href).toBe(`/meldungen/alle?m=${office[0]?.id}`);
    expect(office[1]?.detail).toBe("Ohne Baustelle");
    // Weder Meldungstext noch Namen.
    const text = JSON.stringify(office);
    expect(text).not.toContain("Geheimer Text");
    for (const u of Object.values(SEED.users)) expect(text).not.toContain(u.displayName);

    const own = await entries("aWorker1", ["reports"]);
    expect(own.map((e) => e.href)).toEqual([`/meldungen#meldung-${office[0]?.id}`]);
    expect(await entries("bOffice", ["reports"])).toEqual([]);
  });
});

describe("Vorschau Aushänge", () => {
  it("Titel neuer Aushänge, angeheftete zuerst und kenntlich", async () => {
    for (const [title, pinned] of [
      ["Fest", true],
      ["Neu", false],
    ] as const)
      await createAnnouncement(t.app, ctx("aOffice"), { title, body: "Text", pinned, expiresOn: null });
    const list = await entries("aWorker1", ["announcements"]);
    expect(list.map((e) => [e.title, e.pinned])).toEqual([
      ["Fest", true],
      ["Neu", false],
    ]);
    expect(await entries("bWorker1", ["announcements"])).toEqual([]);
  });
});

describe("Büro-Liste", () => {
  it("Anzahl offener und Status einer Meldung nur mit Recht, nur im eigenen Betrieb", async () => {
    const [first] = await listReports(t.app, ctx("aOffice"), { status: "open" });
    const id = first?.id ?? "";
    const before = await openReportCount(t.app, ctx("aOffice"));
    expect(before).toBe(TODAY_PREVIEW + 1);
    await setReportStatus(t.app, ctx("aOffice"), { reportId: id, status: "in_progress" });
    expect(await openReportCount(t.app, ctx("aOffice"))).toBe(before - 1);
    expect(await reportStatusOf(t.app, ctx("aManagement"), id)).toBe("in_progress");
    expect(await reportStatusOf(t.app, ctx("bOffice"), id)).toBeNull();
    expect(await openReportCount(t.app, ctx("bOffice"))).toBe(0);
    await expect(openReportCount(t.app, ctx("aWorker1"))).rejects.toThrow();
    await expect(reportStatusOf(t.app, ctx("aWorker1"), id)).rejects.toThrow();
  });
});

it("Datum nach deutscher Zeit, auch kurz nach Mitternacht", () => {
  expect(todayLabel(new Date("2026-12-22T23:30:00Z"))).toBe("Mittwoch, 23. Dezember 2026");
});
