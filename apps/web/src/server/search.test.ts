import { randomUUID } from "node:crypto";
import { announcements, auditLog, reports, sites } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAnnouncement } from "@/modules/announcements/service";
import { createReport, setReportStatus } from "@/modules/reports/service";
import { excerpt, likePattern, normalizeQuery } from "@/modules/search";
import { matchAreas, searchAll } from "./search";

const ALL = ["license-check", "reports", "announcements"];
const AREAS = [
  { href: "/baustellen", label: "Baustellen" },
  { href: "/verwaltung/protokoll", label: "Protokoll (wer hat was geändert)" },
];
let t: TestDatabase;
let siteA = "";
const ctx = (key: SeedUserKey) => seedContext(key);

const search = async (key: SeedUserKey, query: string, modules: readonly string[] = ALL) =>
  Object.fromEntries(
    (await searchAll(t.app, ctx(key), modules, AREAS, query)).map((g) => [
      g.id,
      g.hits.map((h) => h.title + (h.detail ? ` | ${h.detail}` : "")),
    ]),
  );

const report = (key: SeedUserKey, text: string, siteId: string | null = null) =>
  createReport(t.app, ctx(key), { kind: "defect", text, siteId, idempotencyKey: randomUUID(), photo: null });

beforeAll(async () => {
  t = await createTestDatabase();
  const [row] = await t.owner
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.tenantId, SEED.tenants.a.id), eq(sites.externalId, "seed-S1")));
  siteA = row?.id ?? "";
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(reports);
  await t.owner.delete(announcements);
  await t.owner.delete(auditLog);
});

describe("Hilfsfunktionen", () => {
  it("Suchtext: getrimmt, Leerraum zusammengefasst, mindestens 2 Zeichen", () => {
    expect(normalizeQuery("  Treppen   haus ")).toBe("Treppen haus");
    expect(normalizeQuery(" a ")).toBeNull();
    expect(normalizeQuery(["ab"])).toBeNull();
    expect(normalizeQuery("x".repeat(300))?.length).toBe(100);
  });

  it("% und _ werden wörtlich gesucht", () => {
    expect(likePattern("50%_a\\")).toBe("%50\\%\\_a\\\\%");
  });

  it("Auszug zeigt die Fundstelle", () => {
    const text = `${"Vorne ".repeat(40)}Feuchtigkeit im Keller ${"hinten ".repeat(40)}`;
    const part = excerpt(text, "feuchtigkeit", 60);
    expect(part).toContain("Feuchtigkeit im Keller");
    expect(part.startsWith("…")).toBe(true);
    expect(part.endsWith("…")).toBe(true);
    expect(excerpt("kurz", "x")).toBe("kurz");
  });

  it("Bereiche nach Namen, ohne Groß-/Kleinschreibung", () => {
    expect(matchAreas(AREAS, "PROTO").hits.map((h) => h.href)).toEqual(["/verwaltung/protokoll"]);
  });
});

describe("searchAll", () => {
  it("findet Baustellen nach Nummer, Name und Ort; Baustelle sieht keine abgeschlossenen", async () => {
    expect((await search("aOffice", "2026-04")).sites).toEqual([
      "2026-042 – Fassade Einfamilienhaus | Beispielhausen",
      "2026-041 – Treppenhaus streichen | Musterstadt",
    ]);
    expect((await search("aOffice", "musterstadt")).sites).toEqual([
      "2026-041 – Treppenhaus streichen | Musterstadt",
      "2026-017 – Büroräume tapezieren | Musterstadt · abgeschlossen",
    ]);
    expect((await search("aWorker1", "musterstadt")).sites).toEqual([
      "2026-041 – Treppenhaus streichen | Musterstadt",
    ]);
    // Anderer Betrieb: nichts aus Betrieb A.
    expect(await search("bOffice", "musterstadt")).toEqual({});
  });

  it("Meldungen: Büro findet alle (protokolliert), Baustelle nur eigene, nie nach Person", async () => {
    await report("aWorker1", "Feuchte Wand im Keller", siteA);
    await report("aWorker2", "Feuchte Decke im Bad");
    await report("bWorker1", "Feuchte Ecke");

    const office = await search("aOffice", "feuchte");
    expect(office.reports).toHaveLength(2);
    expect(office.reports).toContain("Mangel · Baustelle 2026-041 · offen | Feuchte Wand im Keller");
    const views = await t.owner
      .select({ details: auditLog.details })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "report"), eq(auditLog.action, "view")));
    expect(views).toEqual([{ details: { count: 2 } }]);
    // Suchtext steht nirgends im Protokoll.
    expect(JSON.stringify(await t.owner.select().from(auditLog))).not.toContain("feuchte");

    expect((await search("aWorker1", "feuchte")).reports).toEqual([
      "Mangel · Baustelle 2026-041 · offen | Feuchte Wand im Keller",
    ]);
    // Name der meldenden Person ist kein Suchfeld.
    expect((await search("aOffice", "Willi")).reports).toBeUndefined();
    // Über die Baustelle findbar.
    expect((await search("aOffice", "treppenhaus")).reports).toHaveLength(1);
  });

  it("Meldungen: „in Arbeit“ heißt im Treffer nicht „erledigt“", async () => {
    await report("aWorker1", "Gerüst wackelt");
    const [row] = await t.owner.select({ id: reports.id }).from(reports);
    await setReportStatus(t.app, ctx("aOffice"), { reportId: row?.id ?? "", status: "in_progress" });
    expect((await search("aWorker1", "gerüst")).reports).toEqual([expect.stringContaining("· in Arbeit |")]);
  });

  it("Meldungen: Antwort des Büros ist durchsuchbar, Link führt zur richtigen Liste", async () => {
    await report("aWorker1", "Farbe fehlt");
    const [row] = await t.owner.select({ id: reports.id }).from(reports);
    await setReportStatus(t.app, ctx("aOffice"), {
      reportId: row?.id ?? "",
      status: "done",
      reply: "Lieferung Montag",
    });

    const [office] = await searchAll(t.app, ctx("aOffice"), ALL, [], "lieferung");
    expect(office?.hits).toEqual([
      expect.objectContaining({
        detail: "Lieferung Montag",
        href: `/meldungen/alle?erledigt=1&m=${row?.id}#meldung-${row?.id}`,
      }),
    ]);
    const [worker] = await searchAll(t.app, ctx("aWorker1"), ALL, [], "lieferung");
    expect(worker?.hits[0]?.href).toBe(`/meldungen#meldung-${row?.id}`);
  });

  it("Aushänge: nur gültige; ausgeschaltete Module werden nicht durchsucht", async () => {
    await createAnnouncement(t.app, ctx("aOffice"), {
      title: "Betriebsurlaub",
      body: "Vom 23.12. bis 2.1. geschlossen.",
      pinned: false,
      expiresOn: null,
    });
    await createAnnouncement(t.app, ctx("aOffice"), {
      title: "Alter Urlaubsplan",
      body: "abgelaufen",
      pinned: false,
      expiresOn: "2020-01-01",
    });
    await createAnnouncement(t.app, ctx("aOffice"), {
      title: "Lager",
      body: "## Neu\n\nAb **Montag** früher offen.",
      pinned: false,
      expiresOn: null,
    });
    await report("aWorker1", "Urlaubsvertretung fehlt");

    expect((await search("aWorker2", "urlaub")).announcements).toEqual([
      "Betriebsurlaub | Vom 23.12. bis 2.1. geschlossen.",
    ]);
    // Formatzeichen stören weder die Suche noch den Auszug.
    expect((await search("aWorker2", "ab montag früher")).announcements).toEqual([
      "Lager | Neu Ab Montag früher offen.",
    ]);
    expect(await search("aOffice", "urlaub", ["license-check"])).toEqual({});
    expect(await search("bWorker1", "urlaub")).toEqual({});
  });
});
