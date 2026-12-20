import { randomUUID } from "node:crypto";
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
import { unseenReportCounts } from "./badge";
import { escapeLike, KIND_HINT, KIND_LABEL, NOTICE_KINDS, reportInput, STATUS_TRANSITIONS } from "./domain";
import {
  createReport,
  listReports,
  listSiteReports,
  reportSiteFilterOptions,
  setReportStatus,
} from "./service";

const A = SEED.tenants.a.id;
let t: TestDatabase;
let site1 = "";
let site2 = "";
const ctx = (key: SeedUserKey) => seedContext(key);
const create = (key: SeedUserKey, values: Partial<Parameters<typeof createReport>[2]> = {}) =>
  createReport(t.app, ctx(key), {
    kind: "material",
    text: `von ${key}`,
    siteId: null,
    idempotencyKey: randomUUID(),
    photo: null,
    ...values,
  });
const open = async () => listReports(t.app, ctx("aOffice"), { status: "open" });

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

describe("neue Meldungsarten", () => {
  it("Bedenken, Behinderung und Zusatzleistung sind anlegbar und beschriftet", async () => {
    for (const kind of ["concern", "obstruction", "extra"] as const) {
      expect(reportInput.safeParse({ kind, text: "x" }).success).toBe(true);
      expect(KIND_LABEL[kind]).toBeTruthy();
      expect(KIND_HINT[kind]).toBeTruthy();
      expect(NOTICE_KINDS).toContain(kind);
      expect((await create("aWorker1", { kind, text: kind })).created).toBe(true);
    }
    expect((await open()).map((r) => r.kind).sort()).toEqual(["concern", "extra", "obstruction"]);
  });
});

describe("Statusmodell", () => {
  it("offen, in Arbeit, erledigt, wieder offen; ungültige Übergänge werden abgelehnt", async () => {
    await create("aWorker1");
    const [r] = await open();
    if (!r) throw new Error("keine Meldung");
    const set = (status: "open" | "in_progress" | "done") =>
      setReportStatus(t.app, ctx("aOffice"), { reportId: r.id, status });
    expect((await set("open")).ok).toBe(false);
    expect((await set("in_progress")).ok).toBe(true);
    expect((await set("in_progress")).ok).toBe(false);
    expect((await listReports(t.app, ctx("aOffice"), { status: "in_progress" })).map((x) => x.id)).toEqual([
      r.id,
    ]);
    expect((await set("open")).ok).toBe(true);
    expect((await set("in_progress")).ok).toBe(true);
    expect((await set("done")).ok).toBe(true);
    expect((await set("in_progress")).ok).toBe(false);
    expect((await set("open")).ok).toBe(true);
    expect(STATUS_TRANSITIONS.done).toEqual(["open"]);
  });

  it("Zähler am App-Symbol zählt nur offene, nicht angefasste Meldungen", async () => {
    await create("aWorker1", { text: "eins" });
    await create("aWorker1", { text: "zwei" });
    const [first] = await open();
    if (!first) throw new Error("keine Meldung");
    await setReportStatus(t.app, ctx("aOffice"), { reportId: first.id, status: "in_progress" });
    const counts = await t.app
      .withTenant(ctx("aOffice"), (tx) => unseenReportCounts(tx, [SEED.users.aOffice.id]))
      .then((m) => m.get(SEED.users.aOffice.id));
    expect(counts).toBe(1);
  });
});

describe("Filter", () => {
  it("nach Art, Baustelle und Text; % und _ sind keine Platzhalter", async () => {
    await create("aWorker1", { kind: "defect", text: "Riss im Flur", siteId: site1 });
    await create("aWorker1", { kind: "material", text: "100% Farbe fehlt", siteId: site2 });
    await create("aWorker1", { kind: "material", text: "Farbe_weiss alle", siteId: null });
    const list = (o: Parameters<typeof listReports>[2]) =>
      listReports(t.app, ctx("aOffice"), o).then((r) => r.map((x) => x.text).sort());

    expect(await list({ status: "open", kind: "defect" })).toEqual(["Riss im Flur"]);
    expect(await list({ status: "open", siteId: site2 })).toEqual(["100% Farbe fehlt"]);
    expect(await list({ status: "open", q: "riss" })).toEqual(["Riss im Flur"]);
    expect(await list({ status: "open", q: "%" })).toEqual(["100% Farbe fehlt"]);
    expect(await list({ status: "open", q: "_" })).toEqual(["Farbe_weiss alle"]);
    expect(await list({ status: "open", q: "Farbe", kind: "material", siteId: site2 })).toEqual([
      "100% Farbe fehlt",
    ]);
    expect(await list({ status: "done" })).toEqual([]);
    expect(escapeLike("a%b_c\\")).toBe("a\\%b\\_c\\\\");
  });

  it("Baustellen-Auswahl zeigt nur Baustellen mit Meldungen im Status", async () => {
    await create("aWorker1", { siteId: site1 });
    const options = await reportSiteFilterOptions(t.app, ctx("aOffice"), "open");
    expect(options.map((o) => o.id)).toEqual([site1]);
    expect(await reportSiteFilterOptions(t.app, ctx("aOffice"), "done")).toEqual([]);
  });
});

describe("Meldungen einer Baustelle", () => {
  it("Büro sieht alle, Baustelle nur eigene; offene zuerst; andere Mandanten nie", async () => {
    await create("aWorker1", { text: "alt erledigt", siteId: site1 });
    await create("aWorker1", { text: "offen eins", siteId: site1 });
    await create("aWorker2", { text: "von zwei", siteId: site1 });
    await create("aWorker1", { text: "andere Baustelle", siteId: site2 });
    const [done] = await listReports(t.app, ctx("aOffice"), { status: "open", q: "alt erledigt" });
    if (!done) throw new Error("keine Meldung");
    await setReportStatus(t.app, ctx("aOffice"), { reportId: done.id, status: "done" });

    const office = await listSiteReports(t.app, ctx("aOffice"), site1);
    expect(office).toHaveLength(3);
    expect(office.at(-1)?.text).toBe("alt erledigt");
    const own = await listSiteReports(t.app, ctx("aWorker2"), site1);
    expect(own.map((r) => r.text)).toEqual(["von zwei"]);
    expect(own[0]?.reporterName).toBeNull();
    expect(await listSiteReports(t.app, ctx("bOffice"), site1)).toEqual([]);
  });
});
