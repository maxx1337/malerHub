import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reports, sites, users } from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const DENIED = /permission denied|row-level security/;
let activeSiteA = "";
let inactiveSiteA = "";
let siteB = "";

const visible = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) => tx.select({ text: reports.text }).from(reports))
    .then((rows) => rows.map((r) => r.text).sort());

/** Meldung im Namen von `key` über die App-Sicht anlegen. */
const report = (key: SeedUserKey, values: Partial<typeof reports.$inferInsert> = {}) => {
  const ctx = seedContext(key);
  return t.app.withTenant(ctx, (tx) =>
    tx
      .insert(reports)
      .values({
        tenantId: ctx.tenantId,
        createdBy: ctx.userId,
        kind: "defect",
        text: `von ${key}`,
        idempotencyKey: randomUUID(),
        ...values,
      })
      .returning({ id: reports.id }),
  );
};

beforeAll(async () => {
  t = await createTestDatabase();
  const siteId = async (tenantId: string, externalId: string) => {
    const [row] = await t.owner
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.tenantId, tenantId), eq(sites.externalId, externalId)));
    if (!row) throw new Error("Seed-Baustelle fehlt");
    return row.id;
  };
  activeSiteA = await siteId(A, "seed-S1");
  inactiveSiteA = await siteId(A, "seed-S3");
  siteB = await siteId(B, "seed-S1");
  await report("aWorker1", { text: "Worker 1", siteId: activeSiteA });
  await report("aWorker2", { text: "Worker 2" });
  await report("aOffice", { text: "Büro A" });
  await report("bWorker1", { text: "Worker B", siteId: siteB });
});
afterAll(async () => {
  await t?.close();
});

describe("reports", () => {
  it("Büro, Geschäftsführung und Admin sehen alle Meldungen des eigenen Betriebs", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement"] as const) {
      expect(await visible(key)).toEqual(["Büro A", "Worker 1", "Worker 2"]);
    }
    expect(await visible("bOffice")).toEqual(["Worker B"]);
  });

  it("Baustelle sieht nur eigene Meldungen", async () => {
    expect(await visible("aWorker1")).toEqual(["Worker 1"]);
    expect(await visible("aWorker2")).toEqual(["Worker 2"]);
    expect(await visible("bWorker1")).toEqual(["Worker B"]);
  });

  it("melden nur im eigenen Namen, im eigenen Betrieb, offen und ohne Job-Vermerk", async () => {
    await expectDbError(report("aWorker1", { createdBy: SEED.users.aWorker2.id }), DENIED);
    await expectDbError(report("aWorker1", { tenantId: B }), DENIED);
    await expectDbError(report("aWorker1", { status: "done", doneAt: new Date() }), DENIED);
    await expectDbError(report("aWorker1", { notifiedAt: new Date() }), DENIED);
    // Antwort und Erledigt-Vermerk kommen nur vom Büro bzw. Job.
    await expectDbError(report("aWorker1", { reply: "selbst" }), DENIED);
    await expectDbError(report("aWorker1", { doneNotifiedAt: new Date() }), DENIED);
  });

  it("Antwort schreiben nur Admin und Büro; Erledigt-Vermerk nur der Job", async () => {
    const reply = (key: SeedUserKey) =>
      t.app.withTenant(seedContext(key), (tx) =>
        tx
          .update(reports)
          .set({ reply: "Kommt morgen" })
          .where(eq(reports.text, "Worker 2"))
          .returning({ id: reports.id }),
      );
    expect(await reply("aWorker2")).toEqual([]);
    expect(await reply("aManagement")).toEqual([]);
    expect(await reply("bOffice")).toEqual([]);
    expect(await reply("aOffice")).toHaveLength(1);
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.update(reports).set({ doneNotifiedAt: new Date() })),
      DENIED,
    );
    const marked = await t.jobs.withTenant(A, (tx) =>
      tx
        .update(reports)
        .set({ doneNotifiedAt: new Date() })
        .where(eq(reports.text, "Worker 2"))
        .returning({ id: reports.id }),
    );
    expect(marked).toHaveLength(1);
    // Die meldende Person sieht die Antwort.
    const [mine] = await t.app.withTenant(seedContext("aWorker2"), (tx) =>
      tx.select({ reply: reports.reply }).from(reports).where(eq(reports.text, "Worker 2")),
    );
    expect(mine?.reply).toBe("Kommt morgen");
  });

  it("Baustelle meldet nur zu Baustellen, die sie sehen darf (aktiv, eigener Betrieb)", async () => {
    await expectDbError(report("aWorker1", { siteId: inactiveSiteA }), DENIED);
    await expectDbError(report("aWorker1", { siteId: siteB }), DENIED);
    // Büro sieht auch abgeschlossene Baustellen.
    expect(await report("aOffice", { text: "abgeschlossen", siteId: inactiveSiteA })).toHaveLength(1);
  });

  it("erledigen nur Admin und Büro; nicht in fremden Betrieben; nur Status-Spalten", async () => {
    const set = { status: "done" as const, doneAt: new Date(), updatedAt: new Date() };
    for (const key of ["aWorker1", "aManagement"] as const) {
      const rows = await t.app.withTenant(seedContext(key), (tx) =>
        tx.update(reports).set(set).returning({ id: reports.id }),
      );
      expect(rows, key).toEqual([]);
    }
    const fromB = await t.app.withTenant(seedContext("bOffice"), (tx) =>
      tx.update(reports).set(set).where(eq(reports.text, "Worker 1")).returning({ id: reports.id }),
    );
    expect(fromB).toEqual([]);
    const done = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx.update(reports).set(set).where(eq(reports.text, "Worker 1")).returning({ id: reports.id }),
    );
    expect(done).toHaveLength(1);
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx.update(reports).set({ text: "geändert" }).where(eq(reports.text, "Worker 2")),
      ),
      DENIED,
    );
  });

  it("Vorschaubild: nur der Job im eigenen Betrieb setzt den Schlüssel, nur zu einem Foto", async () => {
    const [row] = await report("aWorker2", {
      text: "mit Foto",
      photoKey: `reports/${A}/${randomUUID()}.jpg`,
      photoByteSize: 10,
    });
    if (!row) throw new Error("keine Meldung");
    const thumbKey = `reports/${A}/${randomUUID()}-thumb.jpg`;
    // App (auch Büro und Admin) schreibt den Schlüssel nie.
    for (const key of ["aWorker2", "aOffice", "aAdmin"] as const) {
      await expectDbError(
        t.app.withTenant(seedContext(key), (tx) =>
          tx.update(reports).set({ thumbKey }).where(eq(reports.id, row.id)),
        ),
        DENIED,
      );
    }
    // Anderer Betrieb: keine Zeile sichtbar, nichts geändert.
    const other = await t.jobs.withTenant(B, (tx) =>
      tx.update(reports).set({ thumbKey }).where(eq(reports.id, row.id)).returning({ id: reports.id }),
    );
    expect(other).toEqual([]);
    const set = await t.jobs.withTenant(A, (tx) =>
      tx.update(reports).set({ thumbKey }).where(eq(reports.id, row.id)).returning({ id: reports.id }),
    );
    expect(set).toHaveLength(1);
    // Ohne Foto gibt es kein Vorschaubild.
    const [plain] = await report("aWorker2", { text: "ohne Foto" });
    if (!plain) throw new Error("keine Meldung");
    await expectDbError(
      t.jobs.withTenant(A, (tx) =>
        tx
          .update(reports)
          .set({ thumbKey: `reports/${A}/${randomUUID()}-thumb.jpg` })
          .where(eq(reports.id, plain.id)),
      ),
      /reports_thumb_ck|check constraint/,
    );
  });

  it("App löscht nie – auch Admin nicht", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.delete(reports)),
      DENIED,
    );
  });

  it("Job: nur eigener Betrieb, vermerkt Benachrichtigung, löscht nur erledigte", async () => {
    const seen = await t.jobs.withTenant(B, (tx) => tx.select({ text: reports.text }).from(reports));
    expect(seen.map((r) => r.text)).toEqual(["Worker B"]);
    const notified = await t.jobs.withTenant(B, (tx) =>
      tx.update(reports).set({ notifiedAt: new Date() }).returning({ id: reports.id }),
    );
    expect(notified).toHaveLength(1);
    await expectDbError(
      t.jobs.withTenant(B, (tx) => tx.update(reports).set({ text: "x" })),
      DENIED,
    );
    const deleted = await t.jobs.withTenant(A, (tx) => tx.delete(reports).returning({ text: reports.text }));
    expect(deleted.map((r) => r.text)).toEqual(["Worker 1"]);
    expect(await visible("bOffice")).toEqual(["Worker B"]);
  });

  it("Job liest die Rolle der Personen (Push nur an Admin/Büro)", async () => {
    const rows = await t.jobs.withTenant(A, (tx) =>
      tx.select({ id: users.id, role: users.roleKey }).from(users).where(eq(users.roleKey, "office")),
    );
    expect(rows.map((r) => r.id)).toEqual([SEED.users.aOffice.id]);
  });

  it("wird die meldende Person gelöscht, bleibt die Meldung ohne Personenbezug", async () => {
    const [row] = await report("aWorker2", { text: "bleibt" });
    if (!row) throw new Error("keine Meldung");
    await t.owner.update(users).set({ status: "disabled" }).where(eq(users.id, SEED.users.aWorker2.id));
    await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.delete(users).where(eq(users.id, SEED.users.aWorker2.id)),
    );
    const [after] = await t.owner.select().from(reports).where(eq(reports.id, row.id));
    expect(after?.createdBy).toBeNull();
  });
});
