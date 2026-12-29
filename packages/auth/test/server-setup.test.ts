import { operatorPasskeys, operatorSessions, operators } from "@malerhub/db";
import { MigrationOrderError, openPglite } from "@malerhub/db/admin";
import { createTestDatabase, queryRows, type TestDatabase } from "@malerhub/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { findOperatorInvite } from "../src/operator";
import { describeSetupError, operatorInvite, prepareRoles, SetupError } from "../src/server-setup";

let t: TestDatabase;

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(operators);
});

async function addDevice(operatorId: string): Promise<void> {
  await t.owner.insert(operatorPasskeys).values({
    operatorId,
    publicKey: "test",
    credentialID: `test-${operatorId}`,
    counter: 0,
    deviceType: "singleDevice",
    backedUp: false,
  });
  await t.owner.insert(operatorSessions).values({
    operatorId,
    token: `test-${operatorId}`,
    expiresAt: new Date(Date.now() + 60_000),
  });
}

describe("prepareRoles", () => {
  // Immer eigenes PGlite: Rollen gelten für den ganzen Postgres-Server, ein neues Passwort für app_login würde
  // gleichzeitig laufende Tests stören. Echtes Postgres prüft server/test.sh.
  let own: Awaited<ReturnType<typeof openPglite>>;
  beforeAll(async () => {
    own = await openPglite();
  });
  afterAll(async () => {
    await own?.close();
  });

  it("wiederholbar, app_login ohne Superuser, RLS-Umgehung und geerbte Rechte", async () => {
    await prepareRoles(own.db, "a".repeat(24));
    await prepareRoles(own.db, "b".repeat(48));
    const roles = await queryRows<{ rolname: string; ok: boolean }>(
      own.db,
      sql`SELECT rolname, NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb) AS ok FROM pg_roles
          WHERE rolname IN ('app_login', 'app_user', 'auth_service', 'import_service', 'job_service', 'job_queue', 'operator_service')`,
    );
    expect(roles).toHaveLength(7);
    expect(roles.filter((r) => !r.ok)).toEqual([]);
    const inherited = await queryRows(
      own.db,
      sql`SELECT 1 FROM pg_auth_members WHERE member = 'app_login'::regrole AND (inherit_option OR NOT set_option)`,
    );
    expect(inherited).toEqual([]);
  });

  it("lehnt Passwörter ab, die den SQL-Text verändern könnten", async () => {
    await expect(prepareRoles(own.db, "kurz")).rejects.toThrow("mindestens 24");
    await expect(prepareRoles(own.db, `${"a".repeat(24)}'; DROP TABLE x; --`)).rejects.toThrow();
  });
});

describe("operatorInvite", () => {
  it("erster Start: legt den Provider an, Link gilt; solange kein Gerät da ist, gibt es einen neuen", async () => {
    const first = await operatorInvite(t.owner, { replaceDevice: false });
    expect(await findOperatorInvite(t.auth, first)).toMatchObject({ displayName: "Provider" });
    const second = await operatorInvite(t.owner, { replaceDevice: false });
    expect(await findOperatorInvite(t.auth, first)).toBeNull();
    expect(await findOperatorInvite(t.auth, second)).not.toBeNull();
    expect(await t.owner.select().from(operators)).toHaveLength(1);
  });

  it("normaler Start mit eingerichtetem Gerät: kein Link, Gerät bleibt", async () => {
    const [operator] = await t.owner.insert(operators).values({ displayName: "Otto" }).returning();
    await addDevice(operator?.id ?? "");
    expect(await operatorInvite(t.owner, { replaceDevice: false })).toBeNull();
    expect(await t.owner.select().from(operatorPasskeys)).toHaveLength(1);
  });

  it("Gerät verloren: neuer Link, alter Passkey und Sitzung weg", async () => {
    const [operator] = await t.owner.insert(operators).values({ displayName: "Otto" }).returning();
    await addDevice(operator?.id ?? "");
    const token = await operatorInvite(t.owner, { replaceDevice: true });
    expect(await findOperatorInvite(t.auth, token)).toMatchObject({ displayName: "Otto" });
    expect(await t.owner.select().from(operatorPasskeys)).toEqual([]);
    expect(await t.owner.select().from(operatorSessions)).toEqual([]);
  });

  it("mehrere Provider: rät nicht, wessen Gerät weg ist", async () => {
    const [a] = await t.owner
      .insert(operators)
      .values([{ displayName: "Otto" }, { displayName: "Olga" }])
      .returning();
    await addDevice(a?.id ?? "");
    await expect(operatorInvite(t.owner, { replaceDevice: true })).rejects.toThrow("Mehrere Provider");
    expect(
      await t.owner
        .select()
        .from(operatorPasskeys)
        .where(eq(operatorPasskeys.operatorId, a?.id ?? "")),
    ).toHaveLength(1);
  });
});

describe("describeSetupError", () => {
  it("nennt Ort und Code, aber weder SQL-Text noch Datenwerte", () => {
    const cause = Object.assign(new Error("duplicate key: erika@example.test"), {
      code: "23505",
      detail: "Key (email)=(erika@example.test) already exists.",
      constraint_name: "users_email_key",
    });
    const text = describeSetupError(new Error("Failed query: ALTER ROLE … PASSWORD 'geheim'", { cause }));
    expect(text).toBe("code=23505 constraint_name=users_email_key");
    expect(describeSetupError(new Error("geheim"))).toBe("unbekannt");
    expect(describeSetupError("geheim")).toBe("unbekannt");
    expect(describeSetupError(new MigrationOrderError("übersprungen: 0042_x"))).toBe("übersprungen: 0042_x");
    expect(describeSetupError(new SetupError("Mehrere Provider-Konten."))).toBe("Mehrere Provider-Konten.");
  });
});
