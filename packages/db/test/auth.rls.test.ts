import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  accounts,
  auditLog,
  entraConfigs,
  invitations,
  passkeys,
  sessions,
  tenants,
  users,
  verifications,
} from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  queryRows,
  SEED,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const ids = {
  sessAWorker: "00000000-0000-4000-8000-00000000a001",
  sessAAdmin: "00000000-0000-4000-8000-00000000a002",
  sessBWorker: "00000000-0000-4000-8000-00000000b001",
  pkAWorker: "00000000-0000-4000-8000-00000000a101",
  pkBWorker: "00000000-0000-4000-8000-00000000b101",
};
const inOneDay = () => new Date(Date.now() + 86_400_000);

async function addSession(id: string, userId: string) {
  await t.auth.withAuthService((tx) =>
    tx.insert(sessions).values({
      id,
      userId,
      token: `token-${id}`,
      expiresAt: inOneDay(),
      // Absichtlich falscher Mandant: der Trigger muss ihn überschreiben.
      tenantId: SEED.tenants.b.id,
    }),
  );
}

async function addPasskey(id: string, userId: string) {
  await t.auth.withAuthService((tx) =>
    tx.insert(passkeys).values({
      id,
      userId,
      tenantId: SEED.tenants.a.id,
      publicKey: "pk",
      credentialID: `cred-${id}`,
      counter: 0,
      deviceType: "multiDevice",
      backedUp: true,
    }),
  );
}

beforeAll(async () => {
  t = await createTestDatabase();
  await addSession(ids.sessAWorker, SEED.users.aWorker1.id);
  await addSession(ids.sessAAdmin, SEED.users.aAdmin.id);
  await addSession(ids.sessBWorker, SEED.users.bWorker1.id);
  await addPasskey(ids.pkAWorker, SEED.users.aWorker1.id);
  await addPasskey(ids.pkBWorker, SEED.users.bWorker1.id);
});
afterAll(async () => {
  await t?.close();
});

const sessionCols = { id: sessions.id, userId: sessions.userId };

describe("auth_service (Anmeldeschicht)", () => {
  it("tenant_id kommt per Trigger immer aus users", async () => {
    const rows = await queryRows<{ id: string; tenant_id: string }>(
      t.owner,
      sql`select id, tenant_id from sessions order by id`,
    );
    expect(rows).toEqual([
      { id: ids.sessAWorker, tenant_id: SEED.tenants.a.id },
      { id: ids.sessAAdmin, tenant_id: SEED.tenants.a.id },
      { id: ids.sessBWorker, tenant_id: SEED.tenants.b.id },
    ]);
  });

  it("sieht Benutzer aller Mandanten (vor der Anmeldung nötig)", async () => {
    const rows = await t.auth.withAuthService((tx) => tx.select({ id: users.id }).from(users));
    expect(rows).toHaveLength(Object.keys(SEED.users).length);
  });

  it("kann Benutzer weder anlegen, löschen noch Name/Rolle ändern", async () => {
    await expectDbError(
      t.auth.withAuthService((tx) =>
        tx.insert(users).values({ tenantId: SEED.tenants.a.id, roleKey: "admin", displayName: "X" }),
      ),
      /permission denied/i,
    );
    await expectDbError(
      t.auth.withAuthService((tx) => tx.delete(users).where(eq(users.id, SEED.users.aWorker1.id))),
      /permission denied/i,
    );
    await expectDbError(
      t.auth.withAuthService((tx) =>
        tx.update(users).set({ roleKey: "admin" }).where(eq(users.id, SEED.users.aWorker1.id)),
      ),
      /permission denied/i,
    );
  });

  it("liest von tenants nur id und status", async () => {
    const rows = await t.auth.withAuthService((tx) =>
      tx.select({ id: tenants.id, status: tenants.status }).from(tenants),
    );
    expect(rows).toHaveLength(2);
    await expectDbError(
      t.auth.withAuthService((tx) => tx.select({ name: tenants.name }).from(tenants)),
      /permission denied/i,
    );
  });

  it("hat keinen Zugriff auf fachliche Tabellen (audit_log)", async () => {
    await expectDbError(
      t.auth.withAuthService((tx) => tx.select().from(auditLog)),
      /permission denied/i,
    );
  });
});

describe("sessions (App-Sicht)", () => {
  it("Worker sieht nur eigene Sitzungen", async () => {
    const rows = await t.app.withTenant(seedContext("aWorker1"), (tx) =>
      tx.select(sessionCols).from(sessions),
    );
    expect(rows.map((r) => r.id)).toEqual([ids.sessAWorker]);
  });

  it("Büro sieht Sitzungen im Betrieb, aber nicht die von Admins", async () => {
    const rows = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx.select(sessionCols).from(sessions),
    );
    expect(rows.map((r) => r.id)).toEqual([ids.sessAWorker]);
  });

  it("Token und Zeitstempel sind für die App nicht lesbar (keine Login-Auswertung)", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select({ c: sessions.createdAt }).from(sessions)),
      /permission denied/i,
    );
    await expectDbError(
      t.app.withTenant(seedContext("aWorker1"), (tx) => tx.select().from(sessions)),
      /permission denied/i,
    );
  });

  it("Büro kann Admin-Sitzungen und fremde Mandanten nicht beenden", async () => {
    const deleted = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx
        .delete(sessions)
        .where(sql`${sessions.id} in (${ids.sessAAdmin}, ${ids.sessBWorker})`)
        .returning({ id: sessions.id }),
    );
    expect(deleted).toHaveLength(0);
  });

  it("Büro kann Sitzungen von Mitarbeitenden im eigenen Betrieb beenden", async () => {
    const deleted = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx.delete(sessions).where(eq(sessions.id, ids.sessAWorker)).returning({ id: sessions.id }),
    );
    expect(deleted).toHaveLength(1);
  });
});

describe("passkeys (App-Sicht)", () => {
  const cols = { id: passkeys.id };

  it("Büro A sieht Passkeys von A, nicht von B; Worker nur eigene", async () => {
    const office = await t.app.withTenant(seedContext("aOffice"), (tx) => tx.select(cols).from(passkeys));
    expect(office.map((r) => r.id)).toEqual([ids.pkAWorker]);
    const worker2 = await t.app.withTenant(seedContext("aWorker2"), (tx) => tx.select(cols).from(passkeys));
    expect(worker2).toHaveLength(0);
  });

  it("öffentlicher Schlüssel ist für die App nicht lesbar", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aWorker1"), (tx) => tx.select().from(passkeys)),
      /permission denied/i,
    );
  });

  it("Worker kann fremde Passkeys nicht löschen, Admin B nicht die von A", async () => {
    for (const key of ["aWorker2", "bAdmin"] as const) {
      const deleted = await t.app.withTenant(seedContext(key), (tx) =>
        tx.delete(passkeys).where(eq(passkeys.id, ids.pkAWorker)).returning({ id: passkeys.id }),
      );
      expect(deleted, key).toHaveLength(0);
    }
  });
});

describe("accounts (App-Sicht)", () => {
  const link = async (userId: string) => {
    const [row] = await t.auth.withAuthService((tx) =>
      tx
        .insert(accounts)
        .values({
          userId,
          tenantId: SEED.tenants.a.id,
          providerId: "microsoft-entra",
          accountId: `dir:${userId}`,
        })
        .returning({ id: accounts.id }),
    );
    if (!row) throw new Error("kein Konto");
    return row.id;
  };
  const del = (key: Parameters<typeof seedContext>[0], id: string) =>
    t.app.withTenant(seedContext(key), (tx) =>
      tx.delete(accounts).where(eq(accounts.id, id)).returning({ id: accounts.id }),
    );

  it("Büro löst Verknüpfung von Mitarbeitenden, nicht von Admins; fremde Betriebe und Worker nicht", async () => {
    const worker = await link(SEED.users.aWorker1.id);
    const admin = await link(SEED.users.aAdmin.id);
    expect(await del("aWorker2", worker)).toHaveLength(0);
    expect(await del("bAdmin", worker)).toHaveLength(0);
    expect(await del("aOffice", admin)).toHaveLength(0);
    expect(await del("aOffice", worker)).toHaveLength(1);
    expect(await del("aAdmin", admin)).toHaveLength(1);
  });

  it("Tokens sind für die App nicht lesbar", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select().from(accounts)),
      /permission denied/i,
    );
  });
});

describe("verifications", () => {
  it("für die App gesperrt", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select().from(verifications)),
      /permission denied/i,
    );
  });
});

describe("invitations", () => {
  const invite = (key: "aOffice" | "aAdmin" | "aWorker1", userId: string, extra: object = {}) =>
    t.app.withTenant(seedContext(key), (tx) =>
      tx
        .insert(invitations)
        .values({
          tenantId: SEED.tenants.a.id,
          userId,
          tokenHash: `hash-${Math.random()}`,
          expiresAt: inOneDay(),
          createdBy: SEED.users[key].id,
          ...extra,
        })
        .returning({ id: invitations.id }),
    );

  it("Büro lädt Mitarbeitende im eigenen Betrieb ein", async () => {
    const [row] = await invite("aOffice", SEED.users.aWorker2.id);
    expect(row?.id).toBeTruthy();
  });

  it("Büro kann keine Admins einladen, Admin schon", async () => {
    await expectDbError(invite("aOffice", SEED.users.aAdmin.id), /row-level security/i);
    expect(await invite("aAdmin", SEED.users.aAdmin.id)).toHaveLength(1);
  });

  it("Worker kann nicht einladen", async () => {
    await expectDbError(invite("aWorker1", SEED.users.aWorker1.id), /row-level security/i);
  });

  it("keine Einladung für fremden Mandanten oder in fremdem Namen", async () => {
    await expectDbError(invite("aOffice", SEED.users.bWorker1.id), /row-level security/i);
    await expectDbError(
      invite("aOffice", SEED.users.aWorker1.id, { createdBy: SEED.users.aAdmin.id }),
      /row-level security/i,
    );
  });

  it("Büro B sieht keine Einladungen von A; Token-Hash ist für die App nicht lesbar", async () => {
    const rows = await t.app.withTenant(seedContext("bOffice"), (tx) =>
      tx.select({ id: invitations.id }).from(invitations),
    );
    expect(rows).toHaveLength(0);
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) => tx.select().from(invitations)),
      /permission denied/i,
    );
  });

  it("auth_service löst genau einmal ein und darf nur used_at ändern", async () => {
    const [row] = await invite("aOffice", SEED.users.aWorker1.id, { tokenHash: "einmalig" });
    const use = () =>
      t.auth.withAuthService((tx) =>
        tx
          .update(invitations)
          .set({ usedAt: new Date() })
          .where(eq(invitations.tokenHash, "einmalig"))
          .returning({ id: invitations.id }),
      );
    expect(await use()).toEqual([{ id: row?.id }]);
    expect(await use()).toEqual([]);
    await expectDbError(
      t.auth.withAuthService((tx) =>
        tx.update(invitations).set({ userId: SEED.users.aAdmin.id }).where(eq(invitations.tokenHash, "x")),
      ),
      /permission denied/i,
    );
  });
});

describe("entra_configs", () => {
  beforeAll(async () => {
    for (const [tenant, dir] of [
      [SEED.tenants.a.id, "11111111-1111-4111-8111-111111111111"],
      [SEED.tenants.b.id, "22222222-2222-4222-8222-222222222222"],
    ] as const) {
      await t.owner
        .insert(entraConfigs)
        .values({ tenantId: tenant, directoryId: dir, clientId: "client", clientSecretEnc: "v1:geheim" });
    }
  });

  const pub = { tenantId: entraConfigs.tenantId, enabled: entraConfigs.enabled };

  it("Admin sieht nur die eigene Konfiguration, ohne Secret", async () => {
    const rows = await t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select(pub).from(entraConfigs));
    expect(rows.map((r) => r.tenantId)).toEqual([SEED.tenants.a.id]);
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select().from(entraConfigs)),
      /permission denied/i,
    );
  });

  it("Büro/Worker sehen nichts, niemand in der App darf ändern", async () => {
    for (const key of ["aOffice", "aWorker1"] as const) {
      const rows = await t.app.withTenant(seedContext(key), (tx) => tx.select(pub).from(entraConfigs));
      expect(rows, key).toHaveLength(0);
    }
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.update(entraConfigs).set({ enabled: false })),
      /permission denied/i,
    );
  });

  it("auth_service liest Konfiguration und Betriebs-Kürzel, ändert nichts", async () => {
    const rows = await t.auth.withAuthService((tx) =>
      tx
        .select({ secret: entraConfigs.clientSecretEnc, slug: tenants.slug })
        .from(entraConfigs)
        .innerJoin(tenants, eq(tenants.id, entraConfigs.tenantId)),
    );
    expect(rows).toHaveLength(2);
    await expectDbError(
      t.auth.withAuthService((tx) => tx.update(entraConfigs).set({ enabled: false })),
      /permission denied/i,
    );
  });
});
