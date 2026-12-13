import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runWithTenant } from "../src/admin";
import { auditLog, tenants, users } from "../src/schema";
import { seed } from "../src/seed";
import { createTestDatabase, queryRows, SEED, seedContext, type TestDatabase } from "../src/testing";

let t: TestDatabase;

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

/** Postgres-Fehler kommen je nach Treiber verschachtelt (DrizzleQueryError.cause). */
async function expectDbError(p: Promise<unknown>, pattern: RegExp) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, "Erwartet: Datenbankfehler").not.toBeNull();
  const msg = `${String((err as Error).message)} ${String((err as { cause?: Error }).cause?.message ?? "")}`;
  expect(msg).toMatch(pattern);
}

describe("RLS-Grundgerüst", () => {
  it("jede Tabelle im Schema public hat ENABLE + FORCE ROW LEVEL SECURITY", async () => {
    const list = await queryRows<{ relname: string; rls: boolean; force: boolean }>(
      t.owner,
      sql`
      select c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as force
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname not like '\\_\\_%'
    `,
    );
    expect(list.length).toBeGreaterThanOrEqual(4);
    for (const r of list) {
      expect({ table: r.relname, rls: r.rls, force: r.force }).toEqual({
        table: r.relname,
        rls: true,
        force: true,
      });
    }
  });

  it("jede Tabelle mit tenant_id hat mindestens eine Policy", async () => {
    const list = await queryRows<{ table_name: string; policies: number }>(
      t.owner,
      sql`
      select c.table_name, count(p.policyname)::int as policies
      from information_schema.columns c
      left join pg_policies p on p.schemaname = c.table_schema and p.tablename = c.table_name
      where c.table_schema = 'public' and c.column_name = 'tenant_id'
      group by c.table_name
    `,
    );
    expect(list.length).toBeGreaterThan(0);
    for (const r of list) expect(r.policies, r.table_name).toBeGreaterThan(0);
  });

  it("app_user ist kein Superuser und hat kein BYPASSRLS", async () => {
    const list = await queryRows<{ rolsuper: boolean; rolbypassrls: boolean }>(
      t.owner,
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = 'app_user'`,
    );
    expect(list).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it("ohne Mandanten-Kontext sieht app_user nichts", async () => {
    const count = await t.owner.transaction(async (tx) => {
      await tx.execute(sql`set local role app_user`);
      const a = await tx.select().from(tenants);
      const b = await tx.select().from(users);
      return a.length + b.length;
    });
    expect(count).toBe(0);
  });

  it("Kontext gilt nur innerhalb der Transaktion", async () => {
    // Gleiche Verbindung für Setzen und Prüfen (owner), sonst wäre der Test wirkungslos.
    await runWithTenant(t.owner, seedContext("aAdmin"), async () => {});
    const list = await queryRows<{ v: string | null }>(
      t.owner,
      sql`select current_setting('app.tenant_id', true) as v`,
    );
    expect(list[0]?.v ?? "").toBe("");
  });

  it("withTenant lehnt ungültigen Kontext ab", async () => {
    await expect(
      t.app.withTenant({ tenantId: "x", userId: SEED.users.aAdmin.id, role: "admin" }, async () => 1),
    ).rejects.toThrow(/tenantId/);
    await expect(
      // biome-ignore lint/suspicious/noExplicitAny: absichtlich ungültige Rolle
      t.app.withTenant({ ...seedContext("aAdmin"), role: "root" as any }, async () => 1),
    ).rejects.toThrow(/Rolle/);
  });
});

describe("tenants", () => {
  it("Mandant A sieht nur sich selbst", async () => {
    const rows = await t.app.withTenant(seedContext("aWorker1"), (tx) => tx.select().from(tenants));
    expect(rows.map((r) => r.id)).toEqual([SEED.tenants.a.id]);
  });

  it("Admin von A kann B nicht ändern", async () => {
    const updated = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.update(tenants).set({ name: "gehackt" }).where(eq(tenants.id, SEED.tenants.b.id)).returning(),
    );
    expect(updated).toHaveLength(0);
  });

  it("Admin kann Status, Slug und Einstellungen nicht ändern (nur Betreiber)", async () => {
    for (const set of [{ status: "suspended" as const }, { slug: "neu" }, { settings: { modules: ["x"] } }]) {
      await expectDbError(
        t.app.withTenant(seedContext("aAdmin"), (tx) =>
          tx.update(tenants).set(set).where(eq(tenants.id, SEED.tenants.a.id)),
        ),
        /permission denied/i,
      );
    }
  });

  it("Admin kann den Namen des eigenen Mandanten ändern", async () => {
    const updated = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx
        .update(tenants)
        .set({ name: SEED.tenants.a.name })
        .where(eq(tenants.id, SEED.tenants.a.id))
        .returning({ id: tenants.id }),
    );
    expect(updated).toHaveLength(1);
  });

  it("Worker kann den eigenen Mandanten nicht ändern", async () => {
    const updated = await t.app.withTenant(seedContext("aWorker1"), (tx) =>
      tx.update(tenants).set({ name: "x" }).where(eq(tenants.id, SEED.tenants.a.id)).returning(),
    );
    expect(updated).toHaveLength(0);
  });
});

describe("users", () => {
  it("Büro A sieht alle Mitarbeitenden von A, keine von B", async () => {
    const rows = await t.app.withTenant(seedContext("aOffice"), (tx) => tx.select().from(users));
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.tenantId === SEED.tenants.a.id)).toBe(true);
  });

  it("Worker sieht nur sich selbst", async () => {
    const rows = await t.app.withTenant(seedContext("aWorker1"), (tx) => tx.select().from(users));
    expect(rows.map((r) => r.id)).toEqual([SEED.users.aWorker1.id]);
  });

  it("Worker kann niemanden ändern, auch sich selbst nicht", async () => {
    const updated = await t.app.withTenant(seedContext("aWorker1"), (tx) =>
      tx.update(users).set({ roleKey: "admin" }).where(eq(users.id, SEED.users.aWorker1.id)).returning(),
    );
    expect(updated).toHaveLength(0);
  });

  it("Büro kann niemanden zum Admin machen", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) =>
        tx.update(users).set({ roleKey: "admin" }).where(eq(users.id, SEED.users.aWorker1.id)),
      ),
      /row-level security/i,
    );
  });

  it("Büro A kann keine Mitarbeitenden in B anlegen", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) =>
        tx
          .insert(users)
          .values({ tenantId: SEED.tenants.b.id, roleKey: "worker", displayName: "Eindringling" }),
      ),
      /row-level security/i,
    );
  });

  it("E-Mail ist pro Mandant eindeutig, ohne Groß-/Kleinschreibung", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) =>
        tx.insert(users).values({
          tenantId: SEED.tenants.a.id,
          roleKey: "worker",
          displayName: "Doppelt",
          email: "AWORKER1@example.test",
        }),
      ),
      /users_tenant_email_lower_uq|duplicate key/i,
    );
  });

  it("Büro A kann Mitarbeitende in A anlegen", async () => {
    const [created] = await t.app.withTenant(seedContext("aOffice"), (tx) =>
      tx
        .insert(users)
        .values({ tenantId: SEED.tenants.a.id, roleKey: "worker", displayName: "Neu Test" })
        .returning(),
    );
    expect(created?.tenantId).toBe(SEED.tenants.a.id);
    await t.owner.delete(users).where(eq(users.id, created?.id ?? ""));
  });
});

describe("audit_log", () => {
  it("Admin A sieht nur Einträge von A", async () => {
    const rows = await t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select().from(auditLog));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.tenantId === SEED.tenants.a.id)).toBe(true);
  });

  it("Worker, Büro und Geschäftsführung sehen keine Audit-Einträge", async () => {
    for (const key of ["aWorker1", "aOffice", "aManagement"] as const) {
      const rows = await t.app.withTenant(seedContext(key), (tx) => tx.select().from(auditLog));
      expect(rows, key).toHaveLength(0);
    }
  });

  it("Eintrag nur im eigenen Namen", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aWorker1"), (tx) =>
        tx.insert(auditLog).values({
          tenantId: SEED.tenants.a.id,
          actorUserId: SEED.users.aOffice.id,
          action: "view",
          entityType: "user",
        }),
      ),
      /row-level security/i,
    );
  });

  it("Einträge sind unveränderlich (kein UPDATE/DELETE)", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.update(auditLog).set({ action: "delete" })),
      /permission denied/i,
    );
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.delete(auditLog)),
      /permission denied/i,
    );
  });
});

describe("seed", () => {
  it("ist idempotent", async () => {
    const count = async () =>
      (await queryRows<{ n: number }>(t.owner, sql`select count(*)::int as n from audit_log`))[0]?.n;
    const before = await count();
    await seed(t.owner);
    expect(await count()).toBe(before);
  });
});
