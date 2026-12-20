import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  invitations,
  licenseCheckPhotos,
  licenseCheckSettings,
  licenseChecks,
  licenseDrivers,
  pushSubscriptions,
  sessions,
  userPermissions,
  users,
} from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const checkOf: Partial<Record<SeedUserKey, string>> = {};
const tenantOf = (key: SeedUserKey) => SEED.tenants[SEED.users[key].tenant].id;

async function arrangeDriver(key: SeedUserKey) {
  const tenantId = tenantOf(key);
  const userId = SEED.users[key].id;
  await t.owner.insert(licenseDrivers).values({ tenantId, userId, requiredClasses: ["B"] });
  const [row] = await t.owner
    .insert(licenseChecks)
    .values({ tenantId, userId })
    .returning({ id: licenseChecks.id });
  checkOf[key] = row?.id;
  return row?.id ?? "";
}

function photoValues(key: SeedUserKey, side: "front" | "back" = "front") {
  return {
    tenantId: tenantOf(key),
    checkId: checkOf[key] ?? "",
    userId: SEED.users[key].id,
    side,
    storageKey: `license-check/${tenantOf(key)}/${randomUUID()}.jpg`,
    byteSize: 1000,
    idempotencyKey: randomUUID(),
  };
}

const as = <T>(key: SeedUserKey, fn: Parameters<typeof t.app.withTenant<T>>[1]) =>
  t.app.withTenant(seedContext(key), fn);

beforeAll(async () => {
  t = await createTestDatabase();
  for (const key of ["aWorker1", "aWorker2", "aOffice", "bWorker1"] as const) await arrangeDriver(key);
  await t.owner.insert(licenseCheckPhotos).values([photoValues("aWorker1"), photoValues("bWorker1")]);
});
afterAll(async () => {
  await t?.close();
});

describe("license_* – Mandantentrennung", () => {
  it("Büro A sieht nur Fahrer, Kontrollen und Fotos aus A", async () => {
    const result = await as("aOffice", async (tx) => ({
      drivers: await tx.select().from(licenseDrivers),
      checks: await tx.select().from(licenseChecks),
      photos: await tx.select().from(licenseCheckPhotos),
      settings: await tx.select().from(licenseCheckSettings),
    }));
    const a = SEED.tenants.a.id;
    expect(result.drivers.length).toBe(3);
    expect(result.checks.length).toBe(3);
    expect(result.photos.length).toBe(1);
    expect(result.settings.map((s) => s.tenantId)).toEqual([a]);
    for (const rows of [result.drivers, result.checks, result.photos]) {
      expect(rows.every((r) => r.tenantId === a)).toBe(true);
    }
  });

  it("Büro A kann Daten aus B weder ändern noch löschen", async () => {
    const bCheck = checkOf.bWorker1 ?? "";
    const changed = await as("aOffice", (tx) =>
      tx.update(licenseChecks).set({ rejectionReason: "x" }).where(eq(licenseChecks.id, bCheck)).returning(),
    );
    expect(changed).toEqual([]);
    const deleted = await as("aOffice", (tx) =>
      tx.delete(licenseDrivers).where(eq(licenseDrivers.tenantId, SEED.tenants.b.id)).returning(),
    );
    expect(deleted).toEqual([]);
  });

  it("Einfügen in fremden Betrieb scheitert", async () => {
    await expectDbError(
      as("aOffice", (tx) =>
        tx.insert(licenseChecks).values({ tenantId: SEED.tenants.b.id, userId: SEED.users.bAdmin.id }),
      ),
      /row-level security/,
    );
    await expectDbError(
      as("aOffice", (tx) =>
        tx.insert(licenseDrivers).values({ tenantId: SEED.tenants.b.id, userId: SEED.users.bAdmin.id }),
      ),
      /row-level security/,
    );
  });
});

describe("license_* – Worker nur Eigenes", () => {
  it("Worker sieht nur eigene Kontrolle, eigenen Fahrer-Eintrag, eigene Fotos und keine Einstellungen", async () => {
    const result = await as("aWorker1", async (tx) => ({
      drivers: await tx.select().from(licenseDrivers),
      checks: await tx.select().from(licenseChecks),
      photos: await tx.select().from(licenseCheckPhotos),
      settings: await tx.select().from(licenseCheckSettings),
    }));
    const me = SEED.users.aWorker1.id;
    expect(result.drivers.map((r) => r.userId)).toEqual([me]);
    expect(result.checks.map((r) => r.userId)).toEqual([me]);
    expect(result.photos.map((r) => r.userId)).toEqual([me]);
    expect(result.settings).toEqual([]);
  });

  it("Worker lädt Fotos nur für die eigene offene Kontrolle hoch", async () => {
    await as("aWorker1", (tx) => tx.insert(licenseCheckPhotos).values(photoValues("aWorker1", "back")));
    const foreign = { ...photoValues("aWorker1"), checkId: checkOf.aWorker2 ?? "" };
    await expectDbError(
      as("aWorker1", (tx) => tx.insert(licenseCheckPhotos).values(foreign)),
      /row-level security/,
    );
    const asOther = { ...photoValues("aWorker2"), userId: SEED.users.aWorker1.id };
    await expectDbError(
      as("aWorker2", (tx) => tx.insert(licenseCheckPhotos).values(asOther)),
      /row-level security/,
    );
  });

  it("Worker darf Kontrollen weder anlegen noch prüfen", async () => {
    await expectDbError(
      as("aWorker1", (tx) =>
        tx.insert(licenseChecks).values({ tenantId: SEED.tenants.a.id, userId: SEED.users.aWorker1.id }),
      ),
      /row-level security/,
    );
    const changed = await as("aWorker1", (tx) =>
      tx
        .update(licenseChecks)
        .set({ rejectionReason: "selbst" })
        .where(eq(licenseChecks.userId, SEED.users.aWorker1.id))
        .returning(),
    );
    expect(changed).toEqual([]);
  });
});

describe("license_* – Rollen", () => {
  it("Freischaltung „Fotos prüfen“ (ADR 0031): Baustelle prüft fremde Kontrollen, nie die eigene", async () => {
    await t.owner
      .insert(userPermissions)
      .values({ tenantId: SEED.tenants.a.id, userId: SEED.users.aWorker1.id, permission: "license.review" });
    const [foreignPhoto] = await t.owner
      .insert(licenseCheckPhotos)
      .values(photoValues("aWorker2", "back"))
      .returning({ id: licenseCheckPhotos.id });
    try {
      const result = await as("aWorker1", async (tx) => ({
        checks: await tx.select().from(licenseChecks),
        photos: await tx.select().from(licenseCheckPhotos),
        own: await tx
          .update(licenseChecks)
          .set({ rejectionReason: "x" })
          .where(eq(licenseChecks.id, checkOf.aWorker1 ?? ""))
          .returning(),
        foreign: await tx
          .update(licenseChecks)
          .set({ rejectionReason: "unscharf" })
          .where(eq(licenseChecks.id, checkOf.aWorker2 ?? ""))
          .returning(),
        // Fahrer verwalten ist eine andere Freischaltung.
        drivers: await tx
          .update(licenseDrivers)
          .set({ requiredClasses: ["C"] })
          .returning(),
      }));
      expect(result.checks.length).toBe(3);
      const photosA = await t.owner
        .select()
        .from(licenseCheckPhotos)
        .where(eq(licenseCheckPhotos.tenantId, SEED.tenants.a.id));
      expect(result.photos.length).toBe(photosA.length);
      expect(result.photos.map((p) => p.id)).toContain(foreignPhoto?.id);
      expect(result.own).toEqual([]);
      expect(result.foreign.length).toBe(1);
      expect(result.drivers).toEqual([]);
      // Andere Baustelle ohne Freischaltung sieht weiter nur die eigene Kontrolle.
      expect((await as("aWorker2", (tx) => tx.select().from(licenseChecks))).length).toBe(1);
    } finally {
      await t.owner.delete(userPermissions);
      await t.owner.delete(licenseCheckPhotos).where(eq(licenseCheckPhotos.id, foreignPhoto?.id ?? ""));
    }
  });

  it("Geschäftsführung sieht Kontrollen, aber keine Fotos und darf nicht prüfen", async () => {
    const result = await as("aManagement", async (tx) => ({
      checks: await tx.select().from(licenseChecks),
      photos: await tx.select().from(licenseCheckPhotos),
      changed: await tx.update(licenseChecks).set({ rejectionReason: "x" }).returning(),
    }));
    expect(result.checks.length).toBe(3);
    expect(result.photos).toEqual([]);
    expect(result.changed).toEqual([]);
  });

  it("Büro prüft fremde Kontrollen, aber nie die eigene", async () => {
    const own = await as("aOffice", (tx) =>
      tx
        .update(licenseChecks)
        .set({ rejectionReason: "x" })
        .where(eq(licenseChecks.id, checkOf.aOffice ?? ""))
        .returning(),
    );
    expect(own).toEqual([]);
    const foreign = await as("aOffice", (tx) =>
      tx
        .update(licenseChecks)
        .set({ rejectionReason: "unscharf" })
        .where(eq(licenseChecks.id, checkOf.aWorker2 ?? ""))
        .returning(),
    );
    expect(foreign.length).toBe(1);
  });

  it("Benachrichtigungs-Zeitstempel kann die App nicht ändern (nur der Job)", async () => {
    await expectDbError(
      as("aOffice", (tx) =>
        tx
          .update(licenseChecks)
          .set({ firstReminderAt: new Date() })
          .where(eq(licenseChecks.id, checkOf.aWorker2 ?? "")),
      ),
      /permission denied/,
    );
  });

  it("Fotos werden erst verworfen, dann gelöscht; verworfene lassen sich nicht zurückholen", async () => {
    const [photo] = await as("aOffice", (tx) =>
      tx
        .select()
        .from(licenseCheckPhotos)
        .where(eq(licenseCheckPhotos.checkId, checkOf.aWorker1 ?? "")),
    );
    const id = photo?.id ?? "";
    expect(
      await as("aOffice", (tx) =>
        tx.delete(licenseCheckPhotos).where(eq(licenseCheckPhotos.id, id)).returning(),
      ),
    ).toEqual([]);
    await as("aOffice", (tx) =>
      tx.update(licenseCheckPhotos).set({ discardedAt: new Date() }).where(eq(licenseCheckPhotos.id, id)),
    );
    const restored = await as("aOffice", (tx) =>
      tx
        .update(licenseCheckPhotos)
        .set({ discardedAt: null })
        .where(eq(licenseCheckPhotos.id, id))
        .returning(),
    );
    expect(restored).toEqual([]);
    const deleted = await as("aOffice", (tx) =>
      tx.delete(licenseCheckPhotos).where(eq(licenseCheckPhotos.id, id)).returning(),
    );
    expect(deleted.length).toBe(1);
  });
});

describe("job_service", () => {
  it("sieht nur den gesetzten Betrieb", async () => {
    const a = await t.jobs.withTenant(SEED.tenants.a.id, (tx) => tx.select().from(licenseChecks));
    expect(a.length).toBe(3);
    expect(a.every((r) => r.tenantId === SEED.tenants.a.id)).toBe(true);
    const settings = await t.jobs.withTenant(SEED.tenants.b.id, (tx) =>
      tx.select().from(licenseCheckSettings),
    );
    expect(settings.map((s) => s.tenantId)).toEqual([SEED.tenants.b.id]);
  });

  it("findet Betriebe mit eingeschaltetem Modul", async () => {
    const ids = await t.jobs.activeTenants("license-check");
    expect(ids.sort()).toEqual([SEED.tenants.a.id, SEED.tenants.b.id].sort());
    expect(await t.jobs.activeTenants("gibt-es-nicht")).toEqual([]);
    expect((await t.jobs.activeTenants()).length).toBe(2);
  });

  it("vermerkt Benachrichtigungen, darf aber kein Prüfergebnis setzen", async () => {
    const done = await t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
      tx
        .update(licenseChecks)
        .set({ notifiedAt: new Date() })
        .where(eq(licenseChecks.id, checkOf.aWorker1 ?? ""))
        .returning({ id: licenseChecks.id }),
    );
    expect(done.length).toBe(1);
    await expectDbError(
      t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
        tx
          .update(licenseChecks)
          .set({ status: "approved" })
          .where(eq(licenseChecks.id, checkOf.aWorker1 ?? "")),
      ),
      /permission denied/,
    );
  });

  it("löscht nur geprüfte Kontrollen (Aufbewahrung), keine offenen", async () => {
    const deleted = await t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
      tx
        .delete(licenseChecks)
        .where(eq(licenseChecks.id, checkOf.aWorker1 ?? ""))
        .returning({ id: licenseChecks.id }),
    );
    expect(deleted).toEqual([]);
    expect(
      await t.owner
        .select()
        .from(licenseChecks)
        .where(eq(licenseChecks.id, checkOf.aWorker1 ?? "")),
    ).toHaveLength(1);
  });

  it("liest von Personen nur Status und E-Mail, keine Namen", async () => {
    const rows = await t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
      tx.select({ id: users.id, email: users.email }).from(users),
    );
    expect(rows.length).toBe(Object.values(SEED.users).filter((u) => u.tenant === "a").length);
    await expectDbError(
      t.jobs.withTenant(SEED.tenants.a.id, (tx) => tx.select({ n: users.displayName }).from(users)),
      /permission denied/,
    );
  });

  it("sieht Push-Abos nur im gesetzten Betrieb; die App weiterhin nur eigene", async () => {
    for (const key of ["aWorker1", "bWorker1"] as const) {
      const ctx = seedContext(key);
      await t.app.withTenant(ctx, (tx) =>
        tx.insert(pushSubscriptions).values({
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          endpoint: `https://push.example.test/${key}`,
          p256dh: "p",
          auth: "a",
        }),
      );
    }
    const a = await t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
      tx.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions),
    );
    expect(a.map((r) => r.userId)).toEqual([SEED.users.aWorker1.id]);
  });

  it("löscht nur abgelaufene Sitzungen und nie benutzte, abgelaufene Einladungen", async () => {
    const a = SEED.tenants.a.id;
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 3_600_000);
    const userId = SEED.users.aWorker1.id;
    await t.owner.insert(sessions).values([
      { tenantId: a, userId, token: "abgelaufen", expiresAt: past },
      { tenantId: a, userId, token: "gueltig", expiresAt: future },
    ]);
    await t.owner.insert(invitations).values([
      { tenantId: a, userId, tokenHash: "h1", expiresAt: past },
      { tenantId: a, userId, tokenHash: "h2", expiresAt: past, usedAt: past },
      { tenantId: a, userId, tokenHash: "h3", expiresAt: future },
    ]);
    const deleted = await t.jobs.withTenant(a, async (tx) => ({
      sessions: await tx.delete(sessions).returning({ id: sessions.id }),
      invitations: await tx.delete(invitations).returning({ id: invitations.id }),
    }));
    expect(deleted.sessions.length).toBe(1);
    expect(deleted.invitations.length).toBe(1);
  });

  it("ohne Betrieb sieht der Job keine fachlichen Daten", async () => {
    const rows = await t.jobs.withTenant(SEED.tenants.a.id, (tx) =>
      tx
        .execute(sql`select set_config('app.tenant_id', '', true)`)
        .then(() => tx.select().from(licenseChecks)),
    );
    expect(rows).toEqual([]);
  });
});
