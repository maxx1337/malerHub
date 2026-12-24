import { generateImportKey } from "@malerhub/shared/import-key";
import { eq, type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OperatorAccessError } from "../src/operator-db";
import {
  auditLog,
  entraConfigs,
  importApiKeys,
  importRuns,
  importStagingRows,
  invitations,
  operators,
} from "../src/schema";
import { createTestDatabase, expectDbError, queryRows, SEED, type TestDatabase } from "../src/testing";

let t: TestDatabase;
let operatorId: string;
let disabledOperatorId: string;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const keyB = generateImportKey();

/** Rohes SQL als operator_service (wie operator-db, aber ohne dessen Schutz), Betrieb optional. */
const asOperator = (tenantId: string | null, query: SQL, opId = () => operatorId) =>
  t.owner.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('role', 'operator_service', true),
                 set_config('app.tenant_id', ${tenantId ?? ""}, true),
                 set_config('app.user_id', ${opId()}, true)`,
    );
    return queryRows<Record<string, unknown>>(tx as never, query);
  });

beforeAll(async () => {
  t = await createTestDatabase();
  const [op, disabled] = await t.owner
    .insert(operators)
    .values([{ displayName: "Otto Betreiber" }, { displayName: "Gesperrt", status: "disabled" }])
    .returning({ id: operators.id });
  operatorId = op?.id ?? "";
  disabledOperatorId = disabled?.id ?? "";
  await t.owner.insert(importApiKeys).values({ tenantId: B, name: "Büro B", ...keyB });
  await t.owner.insert(entraConfigs).values({
    tenantId: B,
    directoryId: "00000000-0000-4000-8000-00000000000b",
    clientId: "client-b",
    clientSecretEnc: "geheim",
  });
});
afterAll(async () => {
  await t?.close();
});

describe("Betreiber-Zugang", () => {
  it("gesperrte oder unbekannte Betreiber dürfen nichts", async () => {
    await expect(t.operator.listTenants(disabledOperatorId)).rejects.toBeInstanceOf(OperatorAccessError);
    await expect(t.operator.listTenants("00000000-0000-4000-8000-000000000999")).rejects.toBeInstanceOf(
      OperatorAccessError,
    );
    await expect(t.operator.listTenants("kein-uuid")).rejects.toBeInstanceOf(OperatorAccessError);
  });

  it("sieht alle Betriebe und nur sich selbst", async () => {
    const list = await t.operator.listTenants(operatorId);
    expect(list.map((x) => x.slug).sort()).toEqual([SEED.tenants.a.slug, SEED.tenants.b.slug].sort());
    expect(list.find((x) => x.id === A)?.modules).toEqual([
      "license-check",
      "reports",
      "announcements",
      "training",
    ]);
    expect(await t.operator.self(operatorId)).toEqual({ displayName: "Otto Betreiber" });
    expect(await asOperator(null, sql`select id from operators`)).toHaveLength(1);
  });

  it("App und Import-Dienst sehen keine Betreiber", async () => {
    await expectDbError(
      t.app.withTenant({ tenantId: A, userId: SEED.users.aAdmin.id, role: "admin" }, (tx) =>
        tx.select().from(operators),
      ),
      /permission denied/,
    );
  });
});

describe("Betrieb anlegen und ändern", () => {
  it("legt an, protokolliert im neuen Betrieb, Kürzel eindeutig", async () => {
    const created = await t.operator.createTenant(operatorId, { slug: "neu-betrieb", name: "Neu (Test)" });
    expect(created?.id).toBeDefined();
    expect(await t.operator.createTenant(operatorId, { slug: "neu-betrieb", name: "Doppelt" })).toBeNull();
    await expect(t.operator.createTenant(operatorId, { slug: "Ungültig!", name: "X" })).rejects.toThrow();
    const entries = await t.owner
      .select()
      .from(auditLog)
      .where(eq(auditLog.tenantId, created?.id ?? ""));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorUserId: null, action: "create", entityType: "tenant" });
    expect(entries[0]?.details).toMatchObject({ by: "operator", operatorId });
  });

  it("Module und Status ändern, Einstellungen bleiben erhalten", async () => {
    await t.owner.execute(
      sql`update tenants set settings = '{"modules":[],"x":1}' where slug = 'neu-betrieb'`,
    );
    const tenant = await t.operator.tenantBySlug(operatorId, "neu-betrieb");
    await t.operator.updateTenant(operatorId, tenant?.id ?? "", {
      name: "Neu (Test)",
      modules: ["license-check", "license-check"],
      status: "suspended",
    });
    const after = await queryRows<{ settings: unknown; status: string }>(
      t.owner,
      sql`select settings, status from tenants where slug = 'neu-betrieb'`,
    );
    expect(after[0]).toEqual({ settings: { modules: ["license-check"], x: 1 }, status: "suspended" });
  });

  it("darf keine Betriebe löschen", async () => {
    await expectDbError(asOperator(null, sql`delete from tenants where id = ${B}`), /permission denied/);
  });
});

describe("Betriebsdaten nur im gewählten Betrieb, ohne Geheimnisse", () => {
  it("sieht nur Admins, Schlüssel und Entra des Betriebs", async () => {
    const details = await t.operator.tenantDetails(operatorId, A);
    expect(details.admins.map((x) => x.id)).toEqual([SEED.users.aAdmin.id]);
    expect(details.importKeys).toEqual([]);
    expect(details.entra).toBeNull();
    const b = await t.operator.tenantDetails(operatorId, B);
    expect(b.importKeys.map((k) => k.keyPrefix)).toEqual([keyB.keyPrefix]);
    expect(b.entra?.clientId).toBe("client-b");
  });

  it("kein Lesen von Hash, Secret, Fachdaten, Anmeldedaten, Audit-Log", async () => {
    for (const query of [
      sql`select key_hash from import_api_keys`,
      sql`select client_secret_enc from entra_configs`,
      sql`select token_hash from invitations`,
      sql`select id from license_checks`,
      sql`select id from license_drivers`,
      sql`select external_id from import_staging_rows`,
      sql`select id from sessions`,
      sql`select id from passkeys`,
      sql`select id from push_subscriptions`,
      sql`select id from audit_log`,
      sql`select id from operator_sessions`,
      sql`select invite_token_hash from operators`,
    ]) {
      await expectDbError(asOperator(B, query), /permission denied/);
    }
  });

  it("Personen außer Admins bleiben unsichtbar und können nicht angelegt werden", async () => {
    expect(await asOperator(A, sql`select id from users`)).toEqual([{ id: SEED.users.aAdmin.id }]);
    await expectDbError(
      asOperator(A, sql`insert into users (tenant_id, role_key, display_name) values (${A}, 'worker', 'X')`),
      /row-level security/,
    );
    await expectDbError(
      asOperator(A, sql`insert into users (tenant_id, role_key, display_name) values (${B}, 'admin', 'X')`),
      /row-level security/,
    );
  });

  it("Audit nur mit eigener Betreiber-ID und ohne Person", async () => {
    await expectDbError(
      asOperator(
        A,
        sql`insert into audit_log (tenant_id, action, entity_type, details) values (${A}, 'update', 'x', '{"operatorId":"00000000-0000-4000-8000-000000000999"}')`,
      ),
      /row-level security/,
    );
    await expectDbError(
      asOperator(
        A,
        sql`insert into audit_log (tenant_id, actor_user_id, action, entity_type, details) values (${A}, ${SEED.users.aAdmin.id}, 'update', 'x', ${JSON.stringify({ operatorId })})`,
      ),
      /row-level security/,
    );
  });
});

describe("Sync-Läufe (ADR 0033)", () => {
  const runA = "00000000-0000-4000-8000-0000000000a1";
  const runB = "00000000-0000-4000-8000-0000000000b1";

  beforeAll(async () => {
    const [a] = await t.owner
      .insert(importRuns)
      .values({
        tenantId: A,
        runId: runA,
        entity: "customers",
        chunksTotal: 3,
        receivedChunks: [0, 1],
        rowCount: 7,
      })
      .returning({ id: importRuns.id });
    await t.owner.insert(importStagingRows).values({
      tenantId: A,
      importRunId: a?.id ?? "",
      externalId: "K1",
      data: { name: "Erfundene Kundin" },
    });
    await t.owner.insert(importRuns).values({
      tenantId: B,
      runId: runB,
      entity: "sites",
      chunksTotal: 1,
      receivedChunks: [0],
      status: "held",
    });
  });

  it("sieht Laufdaten nur im gewählten Betrieb", async () => {
    const a = await t.operator.syncRuns(operatorId, A, 50);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      entity: "customers",
      status: "receiving",
      chunksTotal: 3,
      chunksReceived: 2,
      rowCount: 7,
      appliedAt: null,
    });
    expect((await t.operator.syncRuns(operatorId, B, 50)).map((r) => r.status)).toEqual(["held"]);
    expect(await asOperator(A, sql`select tenant_id from import_runs`)).toEqual([{ tenant_id: A }]);
    expect(await asOperator(null, sql`select id from import_runs`)).toEqual([]);
  });

  it("liest keine Zeilen und ändert keine Läufe", async () => {
    await expectDbError(asOperator(A, sql`select data from import_staging_rows`), /permission denied/);
    await expectDbError(asOperator(A, sql`select run_id from import_runs`), /permission denied/);
    await expectDbError(
      asOperator(A, sql`update import_runs set status = 'complete' where tenant_id = ${A}`),
      /permission denied/,
    );
    await expectDbError(asOperator(A, sql`delete from import_runs`), /permission denied/);
  });

  it("gesperrter Betreiber sieht keine Läufe", async () => {
    await expect(t.operator.syncRuns(disabledOperatorId, A, 10)).rejects.toBeInstanceOf(OperatorAccessError);
  });
});

describe("Import-Schlüssel, Entra, Admins", () => {
  it("Schlüssel anlegen und widerrufen nur im gewählten Betrieb", async () => {
    const key = generateImportKey();
    await t.operator.createImportKey(operatorId, A, {
      name: "Büro",
      keyHash: key.keyHash,
      keyPrefix: key.keyPrefix,
    });
    const [created] = (await t.operator.tenantDetails(operatorId, A)).importKeys;
    const [bKey] = (await t.operator.tenantDetails(operatorId, B)).importKeys;
    expect(await t.operator.revokeImportKey(operatorId, A, bKey?.id ?? "")).toBe(false);
    expect(await t.operator.revokeImportKey(operatorId, A, created?.id ?? "")).toBe(true);
    expect(await t.operator.revokeImportKey(operatorId, A, created?.id ?? "")).toBe(false);
  });

  it("Entra einrichten und abschalten", async () => {
    expect(await t.operator.disableEntra(operatorId, A)).toBe(false);
    const input = {
      directoryId: "00000000-0000-4000-8000-00000000000a",
      clientId: "c",
      clientSecretEnc: "enc",
    };
    await t.operator.saveEntra(operatorId, A, input);
    await t.operator.saveEntra(operatorId, A, { ...input, clientId: "c2" });
    expect((await t.operator.tenantDetails(operatorId, A)).entra).toMatchObject({
      clientId: "c2",
      enabled: true,
    });
    expect(await t.operator.disableEntra(operatorId, A)).toBe(true);
    expect((await t.operator.tenantDetails(operatorId, B)).entra?.clientId).toBe("client-b");
  });

  it("Admin anlegen und einladen; keine Einladung für andere Rollen oder Betriebe", async () => {
    const admin = await t.operator.createAdmin(operatorId, A, {
      displayName: "Neu Admin",
      email: "neu@example.test",
    });
    expect(admin).not.toBeNull();
    expect(
      await t.operator.createAdmin(operatorId, A, { displayName: "X", email: "NEU@example.test" }),
    ).toBeNull();
    const invite = (userId: string, tenantId = A) =>
      t.operator.replaceAdminInvitation(operatorId, tenantId, {
        userId,
        tokenHash: generateImportKey().keyHash,
        expiresAt: new Date(Date.now() + 60_000),
      });
    expect(await invite(admin?.id ?? "")).toBe(true);
    expect(await invite(admin?.id ?? "")).toBe(true);
    expect(await invite(SEED.users.aOffice.id)).toBe(false);
    expect(await invite(SEED.users.bAdmin.id)).toBe(false);
    const open = await t.owner
      .select()
      .from(invitations)
      .where(eq(invitations.userId, admin?.id ?? ""));
    expect(open).toHaveLength(1);
    expect(open[0]?.createdBy).toBeNull();
  });
});
