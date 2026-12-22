import { randomUUID } from "node:crypto";
import { importRuns, users } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAnnouncement } from "@/modules/announcements/service";
import { viewOverview } from "@/modules/license-check/overview-view";
import {
  myCheck,
  overview,
  photoUploadTarget,
  recordPhoto,
  saveDriver,
} from "@/modules/license-check/service";
import { createReport } from "@/modules/reports/service";
import { counted, sortTasks } from "@/modules/today";
import { todayTasks } from "./today";

const ALL = ["license-check", "reports"];
let t: TestDatabase;
const ctx = (key: SeedUserKey) => seedContext(key);
const tasks = (key: SeedUserKey, modules: readonly string[] = ALL) => todayTasks(t.app, ctx(key), modules);
const titles = async (key: SeedUserKey, modules?: readonly string[]) =>
  (await tasks(key, modules)).map((x) => `${x.kind}: ${x.title}`);

async function report(key: SeedUserKey) {
  await createReport(t.app, ctx(key), {
    kind: "material",
    text: "Farbe fehlt",
    siteId: null,
    idempotencyKey: randomUUID(),
    photo: null,
  });
}

async function submitPhotos(key: SeedUserKey, checkId: string) {
  for (const side of ["front", "back"] as const) {
    const idempotencyKey = randomUUID();
    expect(await photoUploadTarget(t.app, ctx(key), checkId, idempotencyKey)).toBe("ok");
    await recordPhoto(t.app, ctx(key), {
      checkId,
      side,
      idempotencyKey,
      storageKey: `x/${randomUUID()}.jpg`,
      byteSize: 3,
    });
  }
}

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

describe("Hilfen", () => {
  it("zählt mit Einzahl und Mehrzahl, Aufgaben vor Infos", () => {
    expect(counted(1, "Meldung", "Meldungen")).toBe("1 Meldung");
    expect(counted(3, "Meldung", "Meldungen")).toBe("3 Meldungen");
    const info = { id: "i", title: "i", href: "/", kind: "info" as const };
    const action = { id: "a", title: "a", href: "/", kind: "action" as const };
    expect(sortTasks([info, action]).map((x) => x.id)).toEqual(["a", "i"]);
  });
});

describe("Heute je Rolle", () => {
  it("ohne Daten: nichts zu tun", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement", "aWorker1"] as const) {
      expect(await tasks(key)).toEqual([]);
    }
  });

  it("Meldungen: Büro bearbeitet, Geschäftsführung sieht Stand, Baustelle nur eigene", async () => {
    await report("aWorker1");
    await report("aWorker1");
    expect(await titles("aOffice")).toEqual(["action: 2 offene Meldungen"]);
    expect((await tasks("aOffice"))[0]?.detail).toBe("2 neu seit dem letzten Ansehen");
    expect(await titles("aManagement")).toEqual(["info: 2 offene Meldungen"]);
    expect(await titles("aWorker1")).toEqual(["info: 2 eigene Meldungen in Bearbeitung"]);
    expect(await titles("aWorker2")).toEqual([]);
    // Anderer Betrieb sieht nichts (RLS).
    expect(await titles("bOffice")).toEqual([]);
    // Modul aus: keine Aufgabe.
    expect(await titles("aOffice", ["license-check"])).toEqual([]);
  });

  it("Führerschein: Fahrer fotografiert, Büro prüft (nie sich selbst), Geschäftsführung sieht Bedarf", async () => {
    await saveDriver(t.app, ctx("aOffice"), { userId: SEED.users.aWorker2.id, requiredClasses: ["B"] });
    await saveDriver(t.app, ctx("aAdmin"), { userId: SEED.users.aOffice.id, requiredClasses: ["B"] });
    const reportsOff = ["license-check"];
    expect(await titles("aWorker2", reportsOff)).toEqual(["action: Führerschein fotografieren"]);
    expect(await titles("aManagement", reportsOff)).toEqual([
      "info: Führerscheinkontrolle: 2 Fahrer mit Handlungsbedarf",
    ]);

    const office = await tasks("aOffice", reportsOff);
    const officeCheck = office.find((x) => x.id === "license-mine");
    expect(officeCheck?.title).toBe("Führerschein fotografieren");

    // Beide reichen Fotos ein: Büro prüft nur die fremde, Admin beide.
    for (const key of ["aWorker2", "aOffice"] as const) {
      const mine = await myCheck(t.app, ctx(key));
      await submitPhotos(key, mine?.check?.id ?? "");
    }
    expect(await titles("aWorker2", reportsOff)).toEqual([]);
    expect(await titles("aOffice", reportsOff)).toEqual([
      "action: 1 Führerschein prüfen",
      // Dieselbe Zahl wie der Filter „Handlungsbedarf“: auch die Kontrolle zum Prüfen zählt mit.
      "action: Führerscheinkontrolle: 2 Fahrer mit Handlungsbedarf",
    ]);
    expect(await titles("aAdmin", reportsOff)).toEqual(["action: 2 Führerscheine prüfen"]);
    // Keine Namen in den Aufgaben.
    const text = JSON.stringify(await tasks("aAdmin", reportsOff));
    for (const u of Object.values(SEED.users)) expect(text).not.toContain(u.displayName);
  });

  it("Führerschein: gesperrte Fahrer zählen wie in der Liste mit", async () => {
    await saveDriver(t.app, ctx("aOffice"), { userId: SEED.users.aWorker1.id, requiredClasses: ["B"] });
    const setStatus = (status: "active" | "disabled") =>
      t.owner.update(users).set({ status }).where(eq(users.id, SEED.users.aWorker1.id));
    await setStatus("disabled");
    const { rows } = await overview(t.app, ctx("aManagement"));
    const listed = viewOverview(rows, { filter: "handeln" });
    expect(listed.some((r) => !r.active)).toBe(true);
    expect(await titles("aManagement", ["license-check"])).toEqual([
      `info: Führerscheinkontrolle: ${listed.length} Fahrer mit Handlungsbedarf`,
    ]);
    await setStatus("active");
  });

  it("WinWorker: zurückgehaltener Stand nur für Admin", async () => {
    await t.owner.insert(importRuns).values({
      tenantId: SEED.tenants.a.id,
      runId: randomUUID(),
      entity: "sites",
      chunksTotal: 1,
      status: "held",
      rowCount: 1,
      completedAt: new Date(),
    });
    expect(await titles("aAdmin", [])).toEqual(["action: WinWorker: 1 Stand wartet auf Freigabe"]);
    expect(await titles("aOffice", [])).toEqual([]);
  });

  it("Aushänge: neu für alle außer der schreibenden Person", async () => {
    const only = ["announcements"];
    await createAnnouncement(t.app, ctx("aOffice"), {
      title: "Urlaub",
      body: "Text",
      pinned: false,
      expiresOn: null,
    });
    expect(await titles("aWorker1", only)).toEqual(["action: 1 neuer Aushang"]);
    expect(await titles("aManagement", only)).toEqual(["action: 1 neuer Aushang"]);
    expect(await titles("aOffice", only)).toEqual([]);
    expect(await titles("bWorker1", only)).toEqual([]);
  });
});
