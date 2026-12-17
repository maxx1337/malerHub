import { randomUUID } from "node:crypto";
import { auditLog, passkeys, sessions } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { myAccount, signOutOtherSessions } from "./account";

const DAY = 24 * 60 * 60 * 1000;
let t: TestDatabase;
const ctx = (key: SeedUserKey) => seedContext(key);

async function session(key: SeedUserKey): Promise<string> {
  const user = SEED.users[key];
  const [row] = await t.owner
    .insert(sessions)
    .values({
      tenantId: SEED.tenants[user.tenant].id,
      userId: user.id,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 7 * DAY),
    })
    .returning({ id: sessions.id });
  return row?.id ?? "";
}

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

describe("Mein Konto", () => {
  it("zeigt nur eigene Daten, Anmeldungen und Passkeys, auch dem Büro", async () => {
    const current = await session("aOffice");
    const other = await session("aOffice");
    await session("aWorker1"); // Büro dürfte sie per RLS sehen, gehört aber nicht in „Mein Konto“
    await t.owner.insert(passkeys).values([
      {
        tenantId: SEED.tenants.a.id,
        userId: SEED.users.aOffice.id,
        name: "Handy",
        publicKey: "pk",
        credentialID: randomUUID(),
        counter: 0,
        deviceType: "multiDevice",
        backedUp: true,
      },
      {
        tenantId: SEED.tenants.a.id,
        userId: SEED.users.aWorker1.id,
        name: "fremd",
        publicKey: "pk",
        credentialID: randomUUID(),
        counter: 0,
        deviceType: "singleDevice",
        backedUp: false,
      },
    ]);

    const account = await myAccount(t.app, ctx("aOffice"), current);
    expect(account).toMatchObject({ displayName: "Bea Büro", tenantName: SEED.tenants.a.name });
    expect(account?.sessions).toEqual([
      { id: current, current: true },
      { id: other, current: false },
    ]);
    expect(account?.passkeys.map((p) => [p.name, p.synced])).toEqual([["Handy", true]]);
  });

  it("andere Geräte abmelden: nur eigene, die aktuelle bleibt, protokolliert ohne Inhalte", async () => {
    const current = await session("aWorker2");
    await session("aWorker2");
    await session("aWorker2");
    const colleague = await session("aWorker1");

    expect(await signOutOtherSessions(t.app, ctx("aWorker2"), current)).toBe(2);
    const left = await t.owner
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, SEED.users.aWorker2.id));
    expect(left.map((s) => s.id)).toEqual([current]);
    expect(
      await t.owner.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, colleague)),
    ).toHaveLength(1);
    const [audit] = await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "session"));
    expect(audit).toMatchObject({
      action: "delete",
      actorUserId: SEED.users.aWorker2.id,
      details: { count: 2 },
    });
    expect(await signOutOtherSessions(t.app, ctx("aWorker2"), current)).toBe(0);
  });
});
