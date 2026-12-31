import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import { announcements, inboxReads, reports, users } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { announcementReads, reportsSeenByOffice } from "./read-receipts";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const id = (key: SeedUserKey) => SEED.users[key].id;
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 8, minutes));

const seen = (key: SeedUserKey, inbox: "announcements" | "reports", seenAt: Date) =>
  t.owner
    .insert(inboxReads)
    .values({ tenantId: seedContext(key).tenantId, userId: id(key), inbox, seenAt })
    .onConflictDoUpdate({ target: [inboxReads.userId, inboxReads.inbox], set: { seenAt } });

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(announcements);
  await t.owner.delete(reports);
  await t.owner.delete(inboxReads);
});

describe("Lesehäkchen an Aushängen", () => {
  const post = async (tenantId: string, createdAt: Date, reannouncedAt: Date | null = null) => {
    const [row] = await t.owner
      .insert(announcements)
      .values({ tenantId, title: "Info", body: "b", createdAt, reannouncedAt })
      .returning({ id: announcements.id });
    return row?.id ?? "";
  };

  it("zählt aktive Personen, die seit der (erneuten) Ankündigung geöffnet haben, nur im eigenen Betrieb", async () => {
    const first = await post(A, at(0));
    const later = await post(A, at(10));
    const again = await post(A, at(0), at(20));
    await post(SEED.tenants.b.id, at(0));
    await seen("aOffice", "announcements", at(30));
    await seen("aWorker1", "announcements", at(5));
    await seen("aWorker2", "announcements", at(15));
    await seen("bWorker1", "announcements", at(30));
    // Anderer Eingang zählt nicht.
    await seen("aAdmin", "reports", at(30));
    const total = (await t.owner.select().from(users).where(eq(users.tenantId, A))).length;

    const reads = await announcementReads(t.jobs, seedContext("aOffice"));
    expect(reads.total).toBe(total);
    expect(Object.fromEntries(reads.seen)).toEqual({ [first]: 3, [later]: 2, [again]: 1 });

    await t.owner
      .update(users)
      .set({ status: "disabled" })
      .where(eq(users.id, id("aWorker2")));
    try {
      const without = await announcementReads(t.jobs, seedContext("aAdmin"));
      expect(without.total).toBe(total - 1);
      expect(without.seen.get(first)).toBe(2);
    } finally {
      await t.owner
        .update(users)
        .set({ status: "active" })
        .where(eq(users.id, id("aWorker2")));
    }
  });

  it("nur für Personen, die Aushänge schreiben", async () => {
    for (const key of ["aWorker1", "aManagement"] as const)
      await expect(announcementReads(t.jobs, seedContext(key))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("Lesehäkchen an eigenen Meldungen", () => {
  const report = async (key: SeedUserKey, createdAt: Date) => {
    const [row] = await t.owner
      .insert(reports)
      .values({
        tenantId: seedContext(key).tenantId,
        createdBy: id(key),
        kind: "defect",
        text: "x",
        idempotencyKey: randomUUID(),
        createdAt,
      })
      .returning({ id: reports.id });
    return row?.id ?? "";
  };

  it("gesehen, sobald jemand anderes die Liste danach geöffnet hat; fremde Meldungen nie", async () => {
    const early = await report("aWorker1", at(0));
    const late = await report("aWorker1", at(20));
    const foreign = await report("aWorker2", at(0));
    const own = await report("aOffice", at(0));
    const all = [early, late, foreign, own];
    const check = (key: SeedUserKey) => reportsSeenByOffice(t.jobs, seedContext(key), all);

    expect(await check("aWorker1")).toEqual(new Set());
    await seen("aOffice", "reports", at(10));
    await seen("bOffice", "reports", at(30));
    expect(await check("aWorker1")).toEqual(new Set([early]));
    // Selbst ansehen zählt nicht.
    expect(await check("aOffice")).toEqual(new Set());
    await seen("aAdmin", "reports", at(10));
    expect(await check("aOffice")).toEqual(new Set([own]));
    expect(await reportsSeenByOffice(t.jobs, seedContext("aWorker1"), [])).toEqual(new Set());
  });
});
