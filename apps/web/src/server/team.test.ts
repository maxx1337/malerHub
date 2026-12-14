import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import {
  auditLog,
  invitations,
  licenseChecks,
  passkeys,
  pushSubscriptions,
  type RoleKey,
  sessions,
  users,
} from "@malerhub/db";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeRole, deleteUser, setUserStatus } from "./team";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const admin = seedContext("aAdmin");
const office = seedContext("aOffice");

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

/** Erfundene Person im Betrieb A. */
async function person(roleKey: RoleKey = "worker", status: "active" | "disabled" = "active") {
  const [row] = await t.owner
    .insert(users)
    .values({ tenantId: A, roleKey, status, displayName: "Test Person" })
    .returning({ id: users.id });
  if (!row) throw new Error("keine Person");
  return row.id;
}
const load = async (id: string) => (await t.owner.select().from(users).where(eq(users.id, id)))[0];

describe("Rolle ändern", () => {
  it("Büro ändert Worker, Audit mit Feldname statt Inhalten", async () => {
    const id = await person();
    expect(await changeRole(t.app, office, id, "management")).toEqual({ ok: true });
    expect((await load(id))?.roleKey).toBe("management");
    const [entry] = await t.owner.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(entry).toMatchObject({ action: "update", entityType: "user", actorUserId: SEED.users.aOffice.id });
    expect(entry?.details).toEqual({ field: "role_key", from: "worker", to: "management" });
  });

  it("Büro: keine Admins ändern, niemanden zum Admin machen", async () => {
    const worker = await person();
    const otherAdmin = await person("admin");
    expect(await changeRole(t.app, office, worker, "admin")).toMatchObject({ ok: false });
    expect(await changeRole(t.app, office, otherAdmin, "worker")).toMatchObject({ ok: false });
    expect((await load(otherAdmin))?.roleKey).toBe("admin");
  });

  it("nicht sich selbst, nicht im fremden Betrieb, Worker/Geschäftsführung gar nicht", async () => {
    expect(await changeRole(t.app, admin, SEED.users.aAdmin.id, "worker")).toMatchObject({ ok: false });
    expect(await changeRole(t.app, admin, SEED.users.bWorker1.id, "office")).toMatchObject({ ok: false });
    expect((await load(SEED.users.bWorker1.id))?.roleKey).toBe("worker");
    await expect(changeRole(t.app, seedContext("aManagement"), await person(), "office")).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("letzter aktiver Admin bleibt (z. B. bei gleichzeitigem Herabstufen)", async () => {
    // Veralteter Kontext: Handelnde ist in der DB kein Admin mehr, Bodo ist der einzige Admin in B.
    const stale = { ...seedContext("bOffice"), role: "admin" as const };
    expect(await changeRole(t.app, stale, SEED.users.bAdmin.id, "office")).toEqual({
      ok: false,
      message: "Mindestens eine Person muss Admin bleiben.",
    });
    expect(await setUserStatus(t.app, stale, SEED.users.bAdmin.id, "disabled")).toMatchObject({ ok: false });
    expect(await load(SEED.users.bAdmin.id)).toMatchObject({ roleKey: "admin", status: "active" });
    // Mit einem weiteren Admin geht es.
    const second = await person("admin");
    expect(await changeRole(t.app, admin, second, "office")).toEqual({ ok: true });
  });
});

describe("Sperren und entsperren", () => {
  it("meldet überall ab, entfernt offene Einladungen, behält Passkeys", async () => {
    const id = await person();
    const future = new Date(Date.now() + 3_600_000);
    await t.owner.insert(sessions).values({ tenantId: A, userId: id, token: `s-${id}`, expiresAt: future });
    await t.owner.insert(invitations).values([
      { tenantId: A, userId: id, tokenHash: `open-${id}`, expiresAt: future },
      { tenantId: A, userId: id, tokenHash: `used-${id}`, expiresAt: future, usedAt: new Date() },
    ]);
    await t.owner.insert(passkeys).values({
      id: randomUUID(),
      userId: id,
      tenantId: A,
      publicKey: "pk",
      credentialID: `cred-${id}`,
      counter: 0,
      deviceType: "multiDevice",
      backedUp: true,
    });

    expect(await setUserStatus(t.app, office, id, "disabled")).toEqual({ ok: true });
    expect((await load(id))?.status).toBe("disabled");
    expect(await t.owner.select().from(sessions).where(eq(sessions.userId, id))).toEqual([]);
    const left = await t.owner.select().from(invitations).where(eq(invitations.userId, id));
    expect(left.map((i) => i.tokenHash)).toEqual([`used-${id}`]);
    expect(await t.owner.select().from(passkeys).where(eq(passkeys.userId, id))).toHaveLength(1);

    expect(await setUserStatus(t.app, office, id, "active")).toEqual({ ok: true });
    expect((await load(id))?.status).toBe("active");
  });

  it("nicht sich selbst, Büro keine Admins", async () => {
    expect(await setUserStatus(t.app, office, SEED.users.aOffice.id, "disabled")).toMatchObject({
      ok: false,
    });
    expect(await setUserStatus(t.app, office, SEED.users.aAdmin.id, "disabled")).toMatchObject({ ok: false });
    expect((await load(SEED.users.aAdmin.id))?.status).toBe("active");
  });
});

describe("Löschen", () => {
  it("nur Admin, nur gesperrte Personen; Anmeldedaten und Push-Abos gehen mit", async () => {
    const id = await person();
    await expect(deleteUser(t.app, office, id)).rejects.toThrow(ForbiddenError);
    expect(await deleteUser(t.app, admin, id)).toEqual({
      ok: false,
      message: "Bitte die Person zuerst sperren.",
    });

    await t.owner.insert(pushSubscriptions).values({
      tenantId: A,
      userId: id,
      endpoint: `https://push.example.test/${id}`,
      p256dh: "p",
      auth: "a",
    });
    await setUserStatus(t.app, admin, id, "disabled");
    expect(await deleteUser(t.app, admin, id)).toEqual({ ok: true });
    expect(await load(id)).toBeUndefined();
    expect(await t.owner.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, id))).toEqual(
      [],
    );
    const [entry] = await t.owner
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, id), eq(auditLog.action, "delete")));
    expect(entry).toMatchObject({ entityType: "user", details: {} });
  });

  it("nicht sich selbst, nicht im fremden Betrieb", async () => {
    expect(await deleteUser(t.app, admin, SEED.users.aAdmin.id)).toMatchObject({ ok: false });
    await t.owner.update(users).set({ status: "disabled" }).where(eq(users.id, SEED.users.bWorker1.id));
    expect(await deleteUser(t.app, admin, SEED.users.bWorker1.id)).toMatchObject({ ok: false });
    expect(await load(SEED.users.bWorker1.id)).toBeDefined();
    await t.owner.update(users).set({ status: "active" }).where(eq(users.id, SEED.users.bWorker1.id));
  });

  it("Führerscheinkontrollen verhindern das Löschen (auch in der Datenbank)", async () => {
    const open = await person("worker", "disabled");
    await t.owner.insert(licenseChecks).values({ tenantId: A, userId: open });
    expect(await deleteUser(t.app, admin, open)).toMatchObject({
      ok: false,
      message: expect.stringContaining("als Fahrer entfernen"),
    });

    const approved = await person("worker", "disabled");
    await t.owner.insert(licenseChecks).values({
      tenantId: A,
      userId: approved,
      status: "approved",
      checkedOn: "2026-01-02",
      reviewerName: "Bea Büro",
      licenseClasses: ["B"],
    });
    expect(await deleteUser(t.app, admin, approved)).toMatchObject({
      ok: false,
      message: expect.stringContaining("aufbewahrt"),
    });
    // Sicherheitsnetz: Fremdschlüssel ohne Kaskade.
    await expectDbError(t.owner.delete(users).where(eq(users.id, approved)), /foreign key/);
    expect(await load(approved)).toBeDefined();
  });
});
