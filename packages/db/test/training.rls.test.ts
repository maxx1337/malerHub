import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  trainingAssignments,
  trainingPackages,
  trainingQuestions,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  trainingVersions,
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
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const RLS = /row-level security/;
const DENIED = /permission denied/;
const id = (key: SeedUserKey) => SEED.users[key].id;
const as = <T>(key: SeedUserKey, fn: Parameters<typeof t.app.withTenant<T>>[1]) =>
  t.app.withTenant(seedContext(key), fn);

/** Thema mit veröffentlichtem Quiz je Betrieb. */
const topic = { a: "", b: "", unassigned: "" };
const version = { a: "", b: "", unassigned: "" };

async function arrangeTopic(tenantId: string, title: string) {
  const [created] = await t.owner
    .insert(trainingTopics)
    .values({ tenantId, title })
    .returning({ id: trainingTopics.id });
  const topicId = created?.id ?? "";
  const [v] = await t.owner
    .insert(trainingVersions)
    .values({
      tenantId,
      topicId,
      title,
      body: "Leiter prüfen.",
      questions: [{ text: "Frage", options: ["ja", "nein"], correct: [0], hint: "" }],
      publishedAt: new Date(),
    })
    .returning({ id: trainingVersions.id });
  return { topicId, versionId: v?.id ?? "" };
}

const talkBy = (key: SeedUserKey, person: SeedUserKey, heldOn = "2026-12-01") =>
  as(key, (tx) =>
    tx
      .insert(trainingTalks)
      .values({
        tenantId: A,
        userId: id(person),
        topicId: topic.a,
        heldOn,
        instructorUserId: id(key),
        instructorName: "Test",
      })
      .returning({ id: trainingTalks.id }),
  ).then((rows) => rows[0]?.id ?? "");

const pass = (key: SeedUserKey, over: Partial<typeof trainingRecords.$inferInsert> = {}) =>
  as(key, (tx) =>
    tx
      .insert(trainingRecords)
      .values({
        tenantId: A,
        userId: id(key),
        topicId: topic.a,
        versionId: version.a,
        talkRequired: true,
        paperRequired: false,
        ...over,
      })
      .returning({ id: trainingRecords.id }),
  ).then((rows) => rows[0]?.id ?? "");

const sign = (key: SeedUserKey, recordId: string, talkId: string | null) =>
  as(key, (tx) =>
    tx
      .update(trainingRecords)
      .set({ signedAt: new Date(), signatureKind: "confirmed", talkId })
      .where(eq(trainingRecords.id, recordId))
      .returning({ id: trainingRecords.id }),
  );

beforeAll(async () => {
  t = await createTestDatabase();
  const a = await arrangeTopic(A, "Leitern");
  const other = await arrangeTopic(A, "Lacke");
  const b = await arrangeTopic(B, "Gerüst");
  Object.assign(topic, { a: a.topicId, unassigned: other.topicId, b: b.topicId });
  Object.assign(version, { a: a.versionId, unassigned: other.versionId, b: b.versionId });
  await t.owner.insert(trainingAssignments).values([
    { tenantId: A, userId: id("aWorker1"), topicId: topic.a, dueOn: "2026-12-01" },
    { tenantId: A, userId: id("aWorker2"), topicId: topic.a, dueOn: "2026-12-01" },
    { tenantId: A, userId: id("aOffice"), topicId: topic.a, dueOn: "2026-12-01" },
    { tenantId: B, userId: id("bWorker1"), topicId: topic.b, dueOn: "2026-12-01" },
  ]);
});
beforeEach(async () => {
  await t.owner.delete(trainingRecords);
  await t.owner.delete(trainingTalks);
  await t.owner.delete(trainingQuestions);
  await t.owner.delete(userPermissions);
});
afterAll(async () => {
  await t?.close();
});

describe("training_* – Mandantentrennung", () => {
  it("Büro A sieht nur Daten aus A und kann B nicht ändern", async () => {
    await t.owner.insert(trainingRecords).values({
      tenantId: B,
      userId: id("bWorker1"),
      topicId: topic.b,
      versionId: version.b,
      talkRequired: false,
      paperRequired: false,
    });
    await t.owner
      .insert(trainingQuestions)
      .values({ tenantId: B, userId: id("bWorker1"), topicId: topic.b, body: "Frage B" });
    await t.owner.insert(trainingTalks).values({
      tenantId: B,
      userId: id("bWorker1"),
      topicId: topic.b,
      heldOn: "2026-12-01",
      instructorUserId: id("bOffice"),
      instructorName: "Test",
    });
    await t.owner.insert(trainingPackages).values({ tenantId: B, byteSize: 1 });
    const seen = await as("aOffice", async (tx) => ({
      topics: await tx.select().from(trainingTopics),
      versions: await tx.select().from(trainingVersions),
      assignments: await tx.select().from(trainingAssignments),
      records: await tx.select().from(trainingRecords),
      talks: await tx.select().from(trainingTalks),
      questions: await tx.select().from(trainingQuestions),
      packages: await tx.select().from(trainingPackages),
    }));
    expect(seen.topics).toHaveLength(2);
    expect(seen.versions).toHaveLength(2);
    expect(seen.assignments).toHaveLength(3);
    expect([...seen.topics, ...seen.versions, ...seen.assignments].every((r) => r.tenantId === A)).toBe(true);
    expect([seen.records, seen.talks, seen.questions, seen.packages]).toEqual([[], [], [], []]);
    const changed = await as("aOffice", (tx) =>
      tx.update(trainingTopics).set({ title: "x" }).where(eq(trainingTopics.id, topic.b)).returning(),
    );
    expect(changed).toEqual([]);
    await t.owner.delete(trainingPackages);
  });

  it("keine Zuweisung an Personen oder Themen eines anderen Betriebs", async () => {
    for (const values of [
      { tenantId: A, userId: id("bWorker1"), topicId: topic.a },
      { tenantId: A, userId: id("aManagement"), topicId: topic.b },
      { tenantId: B, userId: id("bWorker1"), topicId: topic.a },
    ]) {
      await expectDbError(
        as("aOffice", (tx) => tx.insert(trainingAssignments).values({ ...values, dueOn: "2026-12-01" })),
        RLS,
      );
    }
  });
});

describe("training_* – Baustelle nur Eigenes", () => {
  it("sieht nur zugewiesene Themen, eigene Zuweisung und eigene Nachweise", async () => {
    await pass("aWorker1");
    await pass("aWorker2");
    const seen = await as("aWorker1", async (tx) => ({
      topics: await tx.select({ id: trainingTopics.id }).from(trainingTopics),
      versions: await tx.select({ id: trainingVersions.id }).from(trainingVersions),
      assignments: await tx.select({ u: trainingAssignments.userId }).from(trainingAssignments),
      records: await tx.select({ u: trainingRecords.userId }).from(trainingRecords),
      names: await tx.select({ id: users.id }).from(users),
    }));
    expect(seen.topics).toEqual([{ id: topic.a }]);
    expect(seen.versions).toEqual([{ id: version.a }]);
    for (const rows of [seen.assignments, seen.records]) expect(rows).toEqual([{ u: id("aWorker1") }]);
    expect(seen.names).toEqual([{ id: id("aWorker1") }]);
  });

  it("sieht keine Entwürfe und kein Paket dazu, nach dem Veröffentlichen beides", async () => {
    const [pkg] = await t.owner
      .insert(trainingPackages)
      .values({
        tenantId: A,
        byteSize: 1,
        status: "ready",
        launchPath: "i.html",
        fileCount: 1,
      })
      .returning({ id: trainingPackages.id });
    const [draft] = await as("aOffice", (tx) =>
      tx
        .insert(trainingVersions)
        .values({
          tenantId: A,
          topicId: topic.a,
          title: "Neu",
          body: "x",
          kind: "scorm",
          packageId: pkg?.id,
        })
        .returning({ id: trainingVersions.id }),
    );
    const see = () =>
      as("aWorker1", async (tx) => [
        (await tx.select({ id: trainingVersions.id }).from(trainingVersions)).length,
        (await tx.select({ id: trainingPackages.id }).from(trainingPackages)).length,
      ]);
    expect(await see()).toEqual([1, 0]);
    await as("aOffice", (tx) =>
      tx
        .update(trainingVersions)
        .set({ publishedAt: new Date() })
        .where(eq(trainingVersions.id, draft?.id ?? "")),
    );
    expect(await see()).toEqual([2, 1]);
    // Veröffentlicht: weder ändern noch löschen.
    const touched = await as("aOffice", async (tx) => [
      ...(await tx
        .update(trainingVersions)
        .set({ body: "y" })
        .where(eq(trainingVersions.id, draft?.id ?? ""))
        .returning()),
      ...(await tx
        .delete(trainingVersions)
        .where(eq(trainingVersions.id, draft?.id ?? ""))
        .returning()),
    ]);
    expect(touched).toEqual([]);
    await t.owner.delete(trainingVersions).where(eq(trainingVersions.id, draft?.id ?? ""));
    await t.owner.delete(trainingPackages);
  });

  it("legt weder Themen noch Zuweisungen noch Pakete an", async () => {
    await expectDbError(
      as("aWorker1", (tx) => tx.insert(trainingTopics).values({ tenantId: A, title: "x" })),
      RLS,
    );
    await expectDbError(
      as("aWorker1", (tx) => tx.insert(trainingPackages).values({ tenantId: A, byteSize: 1 })),
      RLS,
    );
    await expectDbError(
      as("aWorker1", (tx) =>
        tx
          .insert(trainingAssignments)
          .values({ tenantId: A, userId: id("aWorker1"), topicId: topic.unassigned, dueOn: "2026-12-01" }),
      ),
      RLS,
    );
  });

  it("besteht nur für sich selbst und nur zugewiesene Themen, höchstens einmal offen", async () => {
    await expectDbError(pass("aWorker1", { userId: id("aWorker2") }), RLS);
    await expectDbError(pass("aWorker1", { topicId: topic.unassigned, versionId: version.unassigned }), RLS);
    // Version eines anderen Themas unterschieben.
    await expectDbError(pass("aWorker1", { versionId: version.unassigned }), RLS);
    await pass("aWorker1");
    await expectDbError(pass("aWorker1"), /training_records_one_open_uq/);
  });

  it("Rückfragen: eigene sichtbar, fremde und die Geschäftsführung nicht", async () => {
    await as("aWorker1", (tx) =>
      tx
        .insert(trainingQuestions)
        .values({ tenantId: A, userId: id("aWorker1"), topicId: topic.a, body: "Wer prüft die Leiter?" }),
    );
    const count = (key: SeedUserKey) =>
      as(key, (tx) => tx.select({ id: trainingQuestions.id }).from(trainingQuestions)).then((r) => r.length);
    expect(await count("aWorker1")).toBe(1);
    expect(await count("aOffice")).toBe(1);
    expect(await count("aWorker2")).toBe(0);
    expect(await count("aManagement")).toBe(0);
    const answered = await as("aWorker1", (tx) =>
      tx.update(trainingQuestions).set({ resolvedAt: new Date() }).returning(),
    );
    expect(answered).toEqual([]);
  });
});

describe("Gespräch und Unterschrift", () => {
  it("niemand bestätigt sein eigenes Gespräch, auch nicht im Büro", async () => {
    await expectDbError(talkBy("aOffice", "aOffice"), /row-level security|not_self/);
    await expectDbError(talkBy("aWorker1", "aWorker2"), RLS);
    await expectDbError(talkBy("aManagement", "aWorker1"), RLS);
  });

  it("niemand bestätigt im Namen einer anderen Person", async () => {
    await expectDbError(
      as("aOffice", (tx) =>
        tx.insert(trainingTalks).values({
          tenantId: A,
          userId: id("aWorker1"),
          topicId: topic.a,
          heldOn: "2026-12-01",
          instructorUserId: id("aAdmin"),
          instructorName: "Test",
        }),
      ),
      RLS,
    );
  });

  it("Unterschrift nur mit eigenem Gespräch zum selben Thema", async () => {
    const recordId = await pass("aWorker1");
    await expectDbError(sign("aWorker1", recordId, null), /training_records_signed_ck/);
    const foreign = await talkBy("aOffice", "aWorker2");
    await expectDbError(sign("aWorker1", recordId, foreign), RLS);
    const own = await talkBy("aOffice", "aWorker1");
    expect(await sign("aWorker2", recordId, own)).toEqual([]);
    expect(await sign("aWorker1", recordId, own)).toHaveLength(1);
  });

  it("unterschriebener Nachweis ist unveränderlich, Büro kann nur ablegen und stornieren", async () => {
    const recordId = await pass("aWorker1");
    // Vor der Unterschrift hat das Büro keinen Zugriff.
    const early = await as("aOffice", (tx) =>
      tx.update(trainingRecords).set({ cancelledAt: new Date() }).returning(),
    );
    expect(early).toEqual([]);
    const talk = await talkBy("aOffice", "aWorker1");
    await sign("aWorker1", recordId, talk);
    expect(await sign("aWorker1", recordId, talk)).toEqual([]);
    await expectDbError(
      as("aOffice", (tx) => tx.update(trainingRecords).set({ passedAt: new Date() })),
      DENIED,
    );
    await expectDbError(
      as("aAdmin", (tx) => tx.delete(trainingRecords)),
      DENIED,
    );
    await expectDbError(
      as("aOffice", (tx) => tx.delete(trainingTalks)),
      /foreign key/,
    );
    const cancelled = await as("aOffice", (tx) =>
      tx.update(trainingRecords).set({ cancelledAt: new Date() }).returning({ id: trainingRecords.id }),
    );
    expect(cancelled).toHaveLength(1);
    // Nach dem Storno beginnt ein neuer Nachweis, das Gespräch darf wieder zählen.
    expect(await sign("aWorker1", await pass("aWorker1"), talk)).toHaveLength(1);
  });

  it("Freischaltung „Unterweisen“ (ADR 0031): Vorarbeiter bestätigt andere, nie sich, verwaltet nicht", async () => {
    await t.owner
      .insert(userPermissions)
      .values({ tenantId: A, userId: id("aWorker1"), permission: "training.instruct" });
    await talkBy("aWorker1", "aWorker2");
    await expectDbError(talkBy("aWorker1", "aWorker1"), /row-level security|not_self/);
    const seen = await as("aWorker1", async (tx) => ({
      assignments: (await tx.select().from(trainingAssignments)).length,
      names: (await tx.select({ id: users.id }).from(users)).length,
      topics: await tx.update(trainingTopics).set({ title: "x" }).returning(),
    }));
    expect(seen).toEqual({ assignments: 3, names: 5, topics: [] });
  });

  it("Gefahrstoff-Thema geht nie ohne Gespräch", async () => {
    await expectDbError(
      as("aOffice", (tx) =>
        tx
          .insert(trainingTopics)
          .values({ tenantId: A, title: "Lacke", hazardous: true, talkRequired: false }),
      ),
      /training_topics_hazardous_ck/,
    );
  });
});

describe("job_service", () => {
  const job = <T>(fn: Parameters<typeof t.jobs.withTenant<T>>[1]) => t.jobs.withTenant(A, fn);

  it("sieht weder Unterschriften noch Texte und ändert keine Nachweise", async () => {
    await expectDbError(
      job((tx) => tx.select({ s: trainingRecords.signaturePng }).from(trainingRecords)),
      DENIED,
    );
    await expectDbError(
      job((tx) => tx.select({ b: trainingQuestions.body }).from(trainingQuestions)),
      DENIED,
    );
    await expectDbError(
      job((tx) => tx.update(trainingRecords).set({ signedAt: new Date() })),
      DENIED,
    );
    const rows = await job((tx) => tx.select().from(trainingAssignments));
    expect(rows).toHaveLength(3);
  });

  it("vermerkt Hinweise nur im eigenen Betrieb und nur an offenen Nachweisen", async () => {
    const base = {
      tenantId: A,
      topicId: topic.a,
      versionId: version.a,
      talkRequired: true,
      paperRequired: false,
    };
    await t.owner.insert(trainingRecords).values([
      { ...base, userId: id("aWorker1") },
      {
        ...base,
        userId: id("aWorker2"),
        talkRequired: false,
        signedAt: new Date(),
        signatureKind: "confirmed" as const,
      },
    ]);
    await t.owner.insert(trainingTalks).values({
      tenantId: A,
      userId: id("aWorker1"),
      topicId: topic.a,
      heldOn: "2026-12-01",
      instructorUserId: id("aOffice"),
      instructorName: "Test",
    });
    await t.owner
      .insert(trainingQuestions)
      .values({ tenantId: A, userId: id("aWorker1"), topicId: topic.a, body: "?" });
    const at = new Date();
    const mark = (tenantId: string) =>
      t.jobs.withTenant(tenantId, async (tx) => ({
        records: await tx
          .update(trainingRecords)
          .set({ talkNotifiedAt: at })
          .returning({ u: trainingRecords.userId }),
        talks: await tx.update(trainingTalks).set({ notifiedAt: at }).returning({ u: trainingTalks.userId }),
        questions: await tx
          .update(trainingQuestions)
          .set({ officeNotifiedAt: at })
          .returning({ u: trainingQuestions.userId }),
      }));
    expect(await mark(B)).toEqual({ records: [], talks: [], questions: [] });
    const own = [{ u: id("aWorker1") }];
    expect(await mark(A)).toEqual({ records: own, talks: own, questions: own });
    await expectDbError(
      job((tx) => tx.update(trainingTalks).set({ heldOn: "2026-12-02" })),
      DENIED,
    );
    await expectDbError(
      job((tx) => tx.select({ n: trainingTalks.instructorName }).from(trainingTalks)),
      DENIED,
    );
  });

  it("löscht Nachweise nie vor drei Jahren", async () => {
    const base = {
      tenantId: A,
      topicId: topic.a,
      versionId: version.a,
      talkRequired: false,
      paperRequired: false,
      signatureKind: "confirmed" as const,
    };
    await t.owner.insert(trainingRecords).values([
      { ...base, userId: id("aWorker1"), signedAt: sql`now() - interval '35 months'` },
      { ...base, userId: id("aWorker2"), signedAt: sql`now() - interval '37 months'` },
    ]);
    const deleted = await job((tx) => tx.delete(trainingRecords).returning({ u: trainingRecords.userId }));
    expect(deleted).toEqual([{ u: id("aWorker2") }]);
  });

  it("löscht Rückfragen erst 30 Tage nach der Klärung", async () => {
    const base = { tenantId: A, userId: id("aWorker1"), topicId: topic.a };
    await t.owner.insert(trainingQuestions).values([
      { ...base, body: "offen" },
      { ...base, body: "frisch", resolvedAt: sql`now() - interval '29 days'` },
      { ...base, body: "alt", resolvedAt: sql`now() - interval '31 days'` },
    ]);
    expect(
      await job((tx) => tx.delete(trainingQuestions).returning({ id: trainingQuestions.id })),
    ).toHaveLength(1);
  });

  it("löscht nur aussortierte Pakete und alte abgebrochene Uploads", async () => {
    await t.owner.insert(trainingPackages).values([
      { tenantId: A, byteSize: 1 },
      { tenantId: A, byteSize: 1, createdAt: sql`now() - interval '25 hours'` },
      { tenantId: A, byteSize: 1, status: "deleting" },
      { tenantId: A, byteSize: 1, status: "ready", launchPath: "a", fileCount: 1 },
    ]);
    expect(
      await job((tx) => tx.delete(trainingPackages).returning({ id: trainingPackages.id })),
    ).toHaveLength(2);
    await t.owner.delete(trainingPackages);
  });
});
