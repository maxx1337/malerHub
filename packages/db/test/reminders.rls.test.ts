import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reminders, reports } from "../src/schema";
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
const IN_AN_HOUR = new Date(Date.now() + 60 * 60 * 1000);
let reportWorker1 = "";
let reportWorker2 = "";
let reportB = "";

async function report(key: SeedUserKey): Promise<string> {
  const ctx = seedContext(key);
  const [row] = await t.owner
    .insert(reports)
    .values({
      tenantId: ctx.tenantId,
      createdBy: ctx.userId,
      kind: "defect",
      text: `von ${key}`,
      idempotencyKey: randomUUID(),
    })
    .returning({ id: reports.id });
  if (!row) throw new Error("keine Meldung");
  return row.id;
}

const remind = (key: SeedUserKey, reportId: string, values: Partial<typeof reminders.$inferInsert> = {}) => {
  const ctx = seedContext(key);
  return t.app.withTenant(ctx, (tx) =>
    tx
      .insert(reminders)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, reportId, remindAt: IN_AN_HOUR, ...values })
      .returning({ id: reminders.id }),
  );
};

const mine = (key: SeedUserKey) =>
  t.app
    .withTenant(seedContext(key), (tx) => tx.select({ userId: reminders.userId }).from(reminders))
    .then((rows) => rows.length);

beforeAll(async () => {
  t = await createTestDatabase();
  reportWorker1 = await report("aWorker1");
  reportWorker2 = await report("aWorker2");
  reportB = await report("bOffice");
});
afterAll(async () => {
  await t?.close();
});

describe("reminders", () => {
  it("Person legt Erinnerungen nur für sich und nur für sichtbare Meldungen an", async () => {
    await remind("aWorker1", reportWorker1);
    await remind("aOffice", reportWorker1);
    await remind("aOffice", reportWorker2);
    // Baustelle: fremde Meldung nicht sichtbar, also keine Erinnerung.
    await expectDbError(remind("aWorker1", reportWorker2), DENIED);
    // Fremder Mandant und fremde Person.
    await expectDbError(remind("aOffice", reportB), DENIED);
    await expectDbError(remind("aOffice", reportWorker1, { userId: SEED.users.aWorker1.id }), DENIED);
    await expectDbError(remind("aOffice", reportWorker1, { tenantId: B }), DENIED);
  });

  it("jede Person sieht nur die eigenen, auch Admin; Mandant B sieht nichts von A", async () => {
    expect(await mine("aWorker1")).toBe(1);
    expect(await mine("aOffice")).toBe(2);
    expect(await mine("aAdmin")).toBe(0);
    expect(await mine("bAdmin")).toBe(0);
  });

  it("eine Erinnerung je Person und Meldung (Zeit ersetzen per Update, nur eigene)", async () => {
    await expectDbError(remind("aWorker1", reportWorker1), /unique|duplicate/);
    const later = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const own = await t.app.withTenant(seedContext("aWorker1"), (tx) =>
      tx.update(reminders).set({ remindAt: later }).returning({ id: reminders.id }),
    );
    expect(own).toHaveLength(1);
    const foreign = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.update(reminders).set({ remindAt: later }).returning({ id: reminders.id }),
    );
    expect(foreign).toEqual([]);
    const gone = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.delete(reminders).returning({ id: reminders.id }),
    );
    expect(gone).toEqual([]);
  });

  it("Job-Dienst liest und löscht nur im eigenen Mandanten, legt nichts an", async () => {
    expect(await t.jobs.withTenant(A, (tx) => tx.select({ id: reminders.id }).from(reminders))).toHaveLength(
      3,
    );
    expect(await t.jobs.withTenant(B, (tx) => tx.select({ id: reminders.id }).from(reminders))).toEqual([]);
    expect(await t.jobs.withTenant(B, (tx) => tx.delete(reminders).returning({ id: reminders.id }))).toEqual(
      [],
    );
    await expectDbError(
      t.jobs.withTenant(A, (tx) =>
        tx.insert(reminders).values({
          tenantId: A,
          userId: SEED.users.aOffice.id,
          reportId: reportWorker1,
          remindAt: IN_AN_HOUR,
        }),
      ),
      DENIED,
    );
  });

  it("löscht die Meldung, verschwindet die Erinnerung; Person und Meldung bleiben sonst unberührt", async () => {
    await t.owner.delete(reports).where(eq(reports.id, reportWorker2));
    expect(await mine("aOffice")).toBe(1);
    expect(
      await t.jobs.withTenant(A, (tx) => tx.delete(reminders).returning({ id: reminders.id })),
    ).toHaveLength(2);
  });
});
