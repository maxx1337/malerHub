import { randomUUID } from "node:crypto";
import { auditLog, sessions, userPermissions } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveDriver } from "@/modules/license-check/service";
import { setPushMute } from "@/modules/push-mutes";
import { createReport } from "@/modules/reports/service";
import { myDataExport } from "./data-export";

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
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    .returning({ id: sessions.id });
  return row?.id ?? "";
}

const report = (key: SeedUserKey, text: string) =>
  createReport(t.app, ctx(key), {
    kind: "material",
    text,
    siteId: null,
    idempotencyKey: randomUUID(),
    photo: null,
  });

beforeAll(async () => {
  t = await createTestDatabase();
  await saveDriver(t.app, ctx("aOffice"), { userId: SEED.users.aWorker1.id, requiredClasses: ["B", "BE"] });
  await report("aWorker1", "Abdeckfolie fehlt");
  await report("aWorker2", "Leiter kaputt");
  await setPushMute(t.app, ctx("aWorker1"), "announcements", true);
  await setPushMute(t.app, ctx("aWorker2"), "reports-done", true);
});
afterAll(async () => {
  await t?.close();
});

describe("myDataExport", () => {
  it("enthält nur eigene Daten: Konto, Führerscheinkontrolle, eigene Meldungen; protokolliert", async () => {
    const data = await myDataExport(t.app, ctx("aWorker1"), await session("aWorker1"));
    expect(data?.person).toEqual({
      name: "Willi Werker",
      email: "aworker1@example.test",
      rolle: expect.any(String),
      betrieb: SEED.tenants.a.name,
    });
    expect(data?.anmeldung.angemeldeteGeraete).toBe(1);
    expect(data?.anmeldung.benachrichtigungenAus).toEqual(["announcements"]);
    expect(data?.fuehrerscheinkontrolle?.erforderlicheKlassen).toEqual(["B", "BE"]);
    expect(data?.fuehrerscheinkontrolle?.kontrollen).toEqual([expect.objectContaining({ status: "offen" })]);
    expect(data?.meldungen).toEqual([
      expect.objectContaining({ art: "Material fehlt", text: "Abdeckfolie fehlt", status: "offen" }),
    ]);
    expect(JSON.stringify(data)).not.toContain("Leiter kaputt");

    const audit = await t.owner
      .select({ actor: auditLog.actorUserId, entityId: auditLog.entityId, details: auditLog.details })
      .from(auditLog)
      .where(and(eq(auditLog.action, "export"), eq(auditLog.entityType, "user")));
    expect(audit).toEqual([{ actor: SEED.users.aWorker1.id, entityId: SEED.users.aWorker1.id, details: {} }]);
  });

  it("Büro bekommt nur die eigenen Meldungen, nicht die des Betriebs", async () => {
    const data = await myDataExport(t.app, ctx("aOffice"), await session("aOffice"));
    expect(data?.meldungen).toEqual([]);
    expect(data?.fuehrerscheinkontrolle).toBeNull();
  });

  it("anderer Betrieb sieht nichts aus Betrieb A", async () => {
    const data = await myDataExport(t.app, ctx("bWorker1"), await session("bWorker1"));
    expect(data?.meldungen).toEqual([]);
    expect(JSON.stringify(data)).not.toContain("Abdeckfolie");
  });
});

describe("myDataExport: Zuständigkeiten", () => {
  it("enthält eigene Zuständigkeiten (ADR 0031), nicht die anderer Personen", async () => {
    await t.owner.insert(userPermissions).values([
      { tenantId: SEED.tenants.a.id, userId: SEED.users.aWorker1.id, permission: "license.review" },
      { tenantId: SEED.tenants.a.id, userId: SEED.users.aWorker2.id, permission: "announcements.manage" },
    ]);
    try {
      const data = await myDataExport(t.app, ctx("aWorker1"), await session("aWorker1"));
      expect(data?.zustaendigkeiten).toEqual(["Führerscheinkontrolle: Fotos prüfen"]);
      const other = await myDataExport(t.app, ctx("aWorker2"), await session("aWorker2"));
      expect(other?.zustaendigkeiten).toEqual(["Aushänge schreiben"]);
      const none = await myDataExport(t.app, ctx("aOffice"), await session("aOffice"));
      expect(none?.zustaendigkeiten).toEqual([]);
    } finally {
      await t.owner.delete(userPermissions);
    }
  });
});
