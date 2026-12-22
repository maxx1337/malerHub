import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import {
  accounts,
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
import {
  changeRole,
  createInvite,
  createUser,
  deleteUser,
  listTeam,
  resetLogin,
  setUserStatus,
} from "./team";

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

async function addPasskey(userId: string) {
  await t.owner.insert(passkeys).values({
    id: randomUUID(),
    userId,
    tenantId: A,
    publicKey: "pk",
    credentialID: `cred-${randomUUID()}`,
    counter: 0,
    deviceType: "multiDevice",
    backedUp: true,
  });
}

describe("Team ansehen", () => {
  it("nur eigener Betrieb, mit Rollen; Zugang eingerichtet nur für Admin/Büro sichtbar", async () => {
    const id = await person();
    await addPasskey(id);
    const forOffice = await listTeam(t.app, office);
    expect(forOffice.members.every((m) => m.id !== SEED.users.bWorker1.id)).toBe(true);
    expect(forOffice.members.find((m) => m.id === id)).toMatchObject({ roleKey: "worker", hasLogin: true });
    expect(forOffice.roles.map((r) => r.key)).toEqual(expect.arrayContaining(["admin", "worker"]));

    const forManagement = await listTeam(t.app, seedContext("aManagement"));
    expect(forManagement.members.find((m) => m.id === id)?.hasLogin).toBe(false);
  });

  it("Baustelle darf das Team nicht sehen", async () => {
    await expect(listTeam(t.app, seedContext("aWorker1"))).rejects.toThrow(ForbiddenError);
  });
});

describe("Person anlegen", () => {
  it("Büro legt an, Audit ohne Inhalte", async () => {
    const email = `neu-${randomUUID()}@example.test`;
    expect(await createUser(t.app, office, { displayName: "Neue Person", roleKey: "worker", email })).toEqual(
      {
        ok: true,
      },
    );
    const [row] = await t.owner.select().from(users).where(eq(users.email, email));
    expect(row).toMatchObject({ tenantId: A, roleKey: "worker", displayName: "Neue Person" });
    const [entry] = await t.owner
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, row?.id ?? ""), eq(auditLog.action, "create")));
    expect(entry).toMatchObject({ entityType: "user", details: {} });
  });

  it("doppelte E-Mail (auch in anderer Schreibweise): Meldung am Feld, niemand angelegt", async () => {
    const email = `doppelt-${randomUUID()}@example.test`;
    const input = { displayName: "Erste Person", roleKey: "worker" as const, email };
    expect(await createUser(t.app, office, input)).toEqual({ ok: true });
    const again = { ...input, displayName: "Zweite Person", email: email.toUpperCase() };
    expect(await createUser(t.app, office, again)).toEqual({
      ok: false,
      message: "Diese E-Mail-Adresse ist schon vergeben.",
      field: "email",
    });
    expect(await t.owner.select().from(users).where(eq(users.displayName, "Zweite Person"))).toEqual([]);
  });

  it("Büro vergibt keine Admin-Rolle; Geschäftsführung und Baustelle legen niemanden an", async () => {
    const input = { displayName: "Neue Admin", roleKey: "admin" as const, email: null };
    expect(await createUser(t.app, office, input)).toEqual({
      ok: false,
      message: "Diese Rolle dürfen Sie nicht vergeben.",
      field: "roleKey",
    });
    expect(await t.owner.select().from(users).where(eq(users.displayName, "Neue Admin"))).toEqual([]);
    for (const key of ["aManagement", "aWorker1"] as const) {
      await expect(createUser(t.app, seedContext(key), { ...input, roleKey: "worker" })).rejects.toThrow(
        ForbiddenError,
      );
    }
  });
});

describe("Einladungslink", () => {
  it("für aktive Person; ersetzt offene Links, Adresse des Betriebs", async () => {
    const id = await person();
    const first = await createInvite(t.app, office, id, "https://app.example.test/start");
    const second = await createInvite(t.app, office, id, "https://app.example.test/start");
    expect(second).toMatchObject({ baseUrl: "https://app.example.test" });
    expect(second?.token).not.toBe(first?.token);
    expect(second?.expiresAt.getTime()).toBeGreaterThan(Date.now());
    const open = await t.owner.select().from(invitations).where(eq(invitations.userId, id));
    expect(open).toHaveLength(1);
  });

  it("nicht für gesperrte Personen, Admins (Büro), fremde Betriebe; nicht für Geschäftsführung", async () => {
    const url = "https://app.example.test";
    expect(await createInvite(t.app, admin, await person("worker", "disabled"), url)).toBeNull();
    expect(await createInvite(t.app, office, SEED.users.aAdmin.id, url)).toBeNull();
    expect(await createInvite(t.app, admin, SEED.users.bWorker1.id, url)).toBeNull();
    await expect(createInvite(t.app, seedContext("aManagement"), await person(), url)).rejects.toThrow(
      ForbiddenError,
    );
  });
});

describe("Anmeldung zurücksetzen", () => {
  it("entfernt Passkeys, Sitzungen, offene Links und Microsoft-Verknüpfung; Audit nur mit Anzahlen", async () => {
    const id = await person();
    const future = new Date(Date.now() + 3_600_000);
    await addPasskey(id);
    await t.owner.insert(sessions).values({ tenantId: A, userId: id, token: `r-${id}`, expiresAt: future });
    await t.owner.insert(invitations).values([
      { tenantId: A, userId: id, tokenHash: `r-open-${id}`, expiresAt: future },
      { tenantId: A, userId: id, tokenHash: `r-used-${id}`, expiresAt: future, usedAt: new Date() },
    ]);
    await t.owner
      .insert(accounts)
      .values({ id: randomUUID(), tenantId: A, userId: id, accountId: `ms-${id}`, providerId: "microsoft" });

    expect(await resetLogin(t.app, office, id)).toEqual({ ok: true });
    expect(await t.owner.select().from(passkeys).where(eq(passkeys.userId, id))).toEqual([]);
    expect(await t.owner.select().from(sessions).where(eq(sessions.userId, id))).toEqual([]);
    expect(await t.owner.select().from(accounts).where(eq(accounts.userId, id))).toEqual([]);
    const left = await t.owner.select().from(invitations).where(eq(invitations.userId, id));
    expect(left.map((i) => i.tokenHash)).toEqual([`r-used-${id}`]);
    const [entry] = await t.owner
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, id), eq(auditLog.entityType, "login")));
    expect(entry).toMatchObject({
      action: "delete",
      details: { passkeys: 1, sessions: 1, invitations: 1, accounts: 1 },
    });
  });

  it("nicht bei Admins (Büro) oder fremden Betrieben; nicht für Geschäftsführung", async () => {
    await addPasskey(SEED.users.aAdmin.id);
    expect(await resetLogin(t.app, office, SEED.users.aAdmin.id)).toMatchObject({ ok: false });
    expect(
      await t.owner.select().from(passkeys).where(eq(passkeys.userId, SEED.users.aAdmin.id)),
    ).toHaveLength(1);
    expect(await resetLogin(t.app, admin, SEED.users.bWorker1.id)).toMatchObject({ ok: false });
    await expect(resetLogin(t.app, seedContext("aManagement"), await person())).rejects.toThrow(
      ForbiddenError,
    );
  });
});
