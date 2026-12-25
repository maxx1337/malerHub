import { randomUUID } from "node:crypto";
import { sessions, trainingTopics, trainingVersions, users } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { myDataExport } from "@/server/data-export";
import { searchAll } from "@/server/search";
import { deleteUser } from "@/server/team";
import { today } from "./domain";
import * as service from "./service";

/** Unterweisungen in Suche, Datenauskunft und Teamverwaltung. */
let t: TestDatabase;
const A = SEED.tenants.a.id;
const worker = SEED.users.aWorker1;
let topicId = "";

beforeAll(async () => {
  t = await createTestDatabase();
  const [topic] = await t.owner
    .insert(trainingTopics)
    .values({ tenantId: A, title: "Leitern sicher benutzen", talkRequired: false })
    .returning({ id: trainingTopics.id });
  topicId = topic?.id ?? "";
  const [version] = await t.owner
    .insert(trainingVersions)
    .values({
      tenantId: A,
      topicId,
      title: "Leitern sicher benutzen",
      body: "Text",
      questions: [{ text: "?", options: ["ja", "nein"], correct: [0], hint: "" }],
      publishedAt: new Date(),
    })
    .returning({ id: trainingVersions.id });
  const office = seedContext("aOffice");
  await service.assign(t.app, office, {
    topicId,
    userIds: [worker.id, SEED.users.aWorker2.id],
    dueOn: today(),
    intervalMonths: null,
  });
  const me = seedContext("aWorker1");
  await service.submitQuiz(t.app, me, { topicId, versionId: version?.id ?? "", answers: [[0]] });
  await service.signRecord(t.app, me, topicId, { kind: "confirmed" });
  await service.askQuestion(t.app, me, { topicId, body: "Welche Leiter?" });
});
afterAll(async () => {
  await t?.close();
});

const search = async (key: SeedUserKey) =>
  (await searchAll(t.app, seedContext(key), ["training"], [], "LEITER")).flatMap((g) =>
    g.hits.map((h) => h.href),
  );

describe("Suche", () => {
  it("eigene Themen, Büro auch die Verwaltung, andere nichts", async () => {
    expect(await search("aWorker1")).toEqual([`/unterweisungen/${topicId}`]);
    expect(await search("aOffice")).toEqual([`/unterweisungen/themen/${topicId}`]);
    expect(await search("aManagement")).toEqual([]);
    expect(await search("bAdmin")).toEqual([]);
  });
});

describe("Meine Daten", () => {
  it("enthält nur die eigenen Unterweisungen", async () => {
    const exportFor = async (key: SeedUserKey) => {
      const user = SEED.users[key];
      const [session] = await t.owner
        .insert(sessions)
        .values({
          tenantId: A,
          userId: user.id,
          token: randomUUID(),
          expiresAt: new Date(Date.now() + 86_400_000),
        })
        .returning({ id: sessions.id });
      return (await myDataExport(t.app, seedContext(key), session?.id ?? ""))?.unterweisungen;
    };
    const thema = "Leitern sicher benutzen";
    expect(await exportFor("aWorker1")).toEqual({
      zugewiesen: [{ thema, termin: today() }],
      nachweise: [expect.objectContaining({ thema, unterschrift: "per Knopf bestätigt", storniert: null })],
      gespraeche: [],
      rueckfragen: [expect.objectContaining({ frage: "Welche Leiter?", antwort: null })],
    });
    expect(await exportFor("aOffice")).toEqual({
      zugewiesen: [],
      nachweise: [],
      gespraeche: [],
      rueckfragen: [],
    });
  });
});

describe("Person löschen", () => {
  it("geht erst nach Ablauf der Aufbewahrung; ohne Nachweis sofort", async () => {
    const admin = seedContext("aAdmin");
    for (const id of [worker.id, SEED.users.aWorker2.id]) {
      await t.owner.update(users).set({ status: "disabled" }).where(eq(users.id, id));
    }
    expect(await deleteUser(t.app, admin, worker.id)).toMatchObject({
      ok: false,
      message: expect.stringContaining("Nachweise der Unterweisungen"),
    });
    expect(await deleteUser(t.app, admin, SEED.users.aWorker2.id)).toMatchObject({ ok: true });
  });
});
