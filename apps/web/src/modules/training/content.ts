import { authorize } from "@malerhub/auth";
import {
  type AppDatabase,
  type TenantContext,
  type TenantTx,
  trainingAssignments,
  trainingPackages,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  trainingVersions,
  writeAudit,
} from "@malerhub/db";
import { and, asc, count, eq, isNotNull, isNull, max, sql } from "drizzle-orm";
import type * as z from "zod";
import type { Result } from "@/lib/result";
import { withModule } from "@/server/module-guard";
import {
  type DraftInput,
  MAX_INTERVAL,
  MAX_PACKAGE_BYTES,
  MODULE_ID,
  missingForPublish,
  type topicInput,
} from "./domain";
import { publishedVersion } from "./queries";
import { TOPIC_TEMPLATES, templateForTitle } from "./templates";

/**
 * Themen und Inhalte der Unterweisungen (Büro). Veröffentlichte Inhalte ändern sich nie; geändert wird
 * immer ein Entwurf. Erste Schicht `authorize`, zweite Schicht RLS über `withModule`.
 */

const NOT_FOUND = { ok: false, message: "Dieses Thema gibt es nicht mehr." } as const;
const STALE = {
  ok: false,
  message: "Der Entwurf wurde inzwischen geändert. Bitte die Seite neu laden und noch einmal bearbeiten.",
} as const;
const done = { ok: true, data: undefined } as const;

export interface TopicItem {
  id: string;
  title: string;
  hazardous: boolean;
  intervalMonths: number;
  archived: boolean;
  publishedAt: Date | null;
  hasDraft: boolean;
  people: number;
}

export async function listTopics(db: AppDatabase, ctx: TenantContext): Promise<TopicItem[]> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const topics = await tx.select().from(trainingTopics).orderBy(asc(trainingTopics.title));
    const versions = await tx
      .select({
        topicId: trainingVersions.topicId,
        publishedAt: max(trainingVersions.publishedAt),
        drafts: sql<number>`count(*) filter (where ${trainingVersions.publishedAt} is null)::int`,
      })
      .from(trainingVersions)
      .groupBy(trainingVersions.topicId);
    const people = await tx
      .select({ topicId: trainingAssignments.topicId, n: count() })
      .from(trainingAssignments)
      .groupBy(trainingAssignments.topicId);
    const versionOf = new Map(versions.map((v) => [v.topicId, v]));
    const peopleOf = new Map(people.map((p) => [p.topicId, p.n]));
    return topics.map((t) => ({
      id: t.id,
      title: t.title,
      hazardous: t.hazardous,
      intervalMonths: t.intervalMonths,
      archived: t.archivedAt !== null,
      publishedAt: versionOf.get(t.id)?.publishedAt ?? null,
      hasDraft: (versionOf.get(t.id)?.drafts ?? 0) > 0,
      people: peopleOf.get(t.id) ?? 0,
    }));
  });
}

const draftOf = (topicId: string) =>
  and(eq(trainingVersions.topicId, topicId), isNull(trainingVersions.publishedAt));

export async function getTopic(db: AppDatabase, ctx: TenantContext, topicId: string) {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [topic] = await tx.select().from(trainingTopics).where(eq(trainingTopics.id, topicId));
    if (!topic) return null;
    const [draft] = await tx.select().from(trainingVersions).where(draftOf(topicId));
    const published = await publishedVersion(tx, topicId);
    const packageInfo = async (id: string | null) => {
      if (!id) return null;
      const [row] = await tx
        .select({
          id: trainingPackages.id,
          title: trainingPackages.title,
          launchPath: trainingPackages.launchPath,
        })
        .from(trainingPackages)
        .where(and(eq(trainingPackages.id, id), eq(trainingPackages.status, "ready")));
      return row ? { id: row.id, title: row.title || "Lernpaket", launchPath: row.launchPath ?? "" } : null;
    };
    const [people] = await tx
      .select({ n: count() })
      .from(trainingAssignments)
      .where(eq(trainingAssignments.topicId, topicId));
    return {
      topic,
      draft: draft ? { ...draft, package: await packageInfo(draft.packageId) } : null,
      published: published ? { ...published, package: await packageInfo(published.packageId) } : null,
      people: people?.n ?? 0,
    };
  });
}

export async function createTopic(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof topicInput>,
): Promise<Result<{ id: string }>> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [row] = await tx
      .insert(trainingTopics)
      .values({ tenantId: ctx.tenantId, ...input })
      .returning({ id: trainingTopics.id });
    if (!row) throw new Error("Thema nicht gespeichert");
    await tx.insert(trainingVersions).values({ tenantId: ctx.tenantId, topicId: row.id, title: input.title });
    await writeAudit(tx, { action: "create", entityType: "training_topic", entityId: row.id });
    return { ok: true, data: { id: row.id } };
  });
}

/** Welche Standardthemen es im Betrieb schon gibt (am Namen erkannt, auch archivierte). */
async function existingTemplates(tx: TenantTx): Promise<Set<string>> {
  const topics = await tx.select({ title: trainingTopics.title }).from(trainingTopics);
  return new Set(topics.flatMap((t) => templateForTitle(t.title)?.id ?? []));
}

export async function listTemplates(db: AppDatabase, ctx: TenantContext) {
  authorize(ctx, "training.manage");
  const existing = await withModule(db, ctx, MODULE_ID, existingTemplates);
  return TOPIC_TEMPLATES.map((t) => ({
    id: t.id,
    title: t.title,
    hazardous: t.hazardous,
    questions: t.questions.length,
    exists: existing.has(t.id),
  }));
}

/** Gewählte Standardthemen als Entwürfe anlegen. Was es schon gibt, bleibt unverändert. */
export async function createFromTemplates(
  db: AppDatabase,
  ctx: TenantContext,
  templateIds: readonly string[],
): Promise<Result<{ count: number }>> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    // Zweimal gleichzeitig abgeschickt: Der zweite Aufruf wartet und sieht dann die neuen Themen.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`training-templates:${ctx.tenantId}`}, 0))`,
    );
    const existing = await existingTemplates(tx);
    const chosen = TOPIC_TEMPLATES.filter((t) => templateIds.includes(t.id) && !existing.has(t.id));
    for (const template of chosen) {
      const [topic] = await tx
        .insert(trainingTopics)
        .values({
          tenantId: ctx.tenantId,
          title: template.title,
          intervalMonths: MAX_INTERVAL,
          hazardous: template.hazardous,
          talkRequired: true,
        })
        .returning({ id: trainingTopics.id });
      if (!topic) throw new Error("Thema nicht gespeichert");
      await tx.insert(trainingVersions).values({
        tenantId: ctx.tenantId,
        topicId: topic.id,
        title: template.title,
        kind: "quiz",
        body: template.body,
        questions: template.questions,
      });
      await writeAudit(tx, { action: "create", entityType: "training_topic", entityId: topic.id });
    }
    return { ok: true, data: { count: chosen.length } };
  });
}

/** Regeln ändern. Gelten ab dem nächsten Bestehen; vorhandene Nachweise bleiben, wie sie sind. */
export async function updateTopic(
  db: AppDatabase,
  ctx: TenantContext,
  topicId: string,
  input: z.infer<typeof topicInput>,
): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .update(trainingTopics)
      .set({ ...input, updatedAt: sql`now()` })
      .where(eq(trainingTopics.id, topicId))
      .returning({ id: trainingTopics.id });
    if (rows.length === 0) return NOT_FOUND;
    await tx.update(trainingVersions).set({ title: input.title }).where(draftOf(topicId));
    await writeAudit(tx, {
      action: "update",
      entityType: "training_topic",
      entityId: topicId,
      details: { fields: Object.keys(input) },
    });
    return done;
  });
}

/** Archivierte Themen sieht niemand mehr als Aufgabe; Nachweise bleiben bis zum Ende der Frist. */
export async function setTopicArchived(
  db: AppDatabase,
  ctx: TenantContext,
  topicId: string,
  archived: boolean,
): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .update(trainingTopics)
      .set({ archivedAt: archived ? sql`now()` : null, updatedAt: sql`now()` })
      .where(eq(trainingTopics.id, topicId))
      .returning({ id: trainingTopics.id });
    if (rows.length === 0) return NOT_FOUND;
    await writeAudit(tx, {
      action: "update",
      entityType: "training_topic",
      entityId: topicId,
      details: { archived },
    });
    return done;
  });
}

/** Endgültig löschen geht nur, solange es keine Nachweise und Gespräche gibt. */
export async function deleteTopic(db: AppDatabase, ctx: TenantContext, topicId: string): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [record] = await tx
      .select({ id: trainingRecords.id })
      .from(trainingRecords)
      .where(eq(trainingRecords.topicId, topicId))
      .limit(1);
    const [talk] = await tx
      .select({ id: trainingTalks.id })
      .from(trainingTalks)
      .where(eq(trainingTalks.topicId, topicId))
      .limit(1);
    if (record || talk) {
      return {
        ok: false,
        message: "Zu diesem Thema gibt es Nachweise, die aufbewahrt werden müssen. Bitte archivieren.",
      };
    }
    const packages = await tx
      .select({ id: trainingVersions.packageId })
      .from(trainingVersions)
      .where(and(eq(trainingVersions.topicId, topicId), isNotNull(trainingVersions.packageId)));
    const rows = await tx
      .delete(trainingTopics)
      .where(eq(trainingTopics.id, topicId))
      .returning({ id: trainingTopics.id });
    if (rows.length === 0) return NOT_FOUND;
    for (const p of packages) await releasePackage(tx, p.id);
    await writeAudit(tx, { action: "delete", entityType: "training_topic", entityId: topicId });
    return done;
  });
}

// --- Entwurf ---

export async function saveDraft(
  db: AppDatabase,
  ctx: TenantContext,
  topicId: string,
  revision: number,
  input: DraftInput,
): Promise<Result<{ revision: number }>> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .update(trainingVersions)
      .set({ ...input, revision: revision + 1 })
      .where(and(draftOf(topicId), eq(trainingVersions.revision, revision)))
      .returning({ id: trainingVersions.id });
    if (rows.length === 0) return STALE;
    await writeAudit(tx, { action: "update", entityType: "training_content", entityId: rows[0]?.id });
    return { ok: true, data: { revision: revision + 1 } };
  });
}

/** Neuer Entwurf aus dem veröffentlichten Inhalt. Gibt es schon einen, bleibt er. */
export async function startDraft(db: AppDatabase, ctx: TenantContext, topicId: string): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [topic] = await tx
      .select({ title: trainingTopics.title })
      .from(trainingTopics)
      .where(eq(trainingTopics.id, topicId));
    if (!topic) return NOT_FOUND;
    const from = await publishedVersion(tx, topicId);
    await tx
      .insert(trainingVersions)
      .values({
        tenantId: ctx.tenantId,
        topicId,
        title: topic.title,
        ...(from && {
          kind: from.kind,
          body: from.body,
          questions: from.questions,
          packageId: from.packageId,
        }),
      })
      .onConflictDoNothing();
    return done;
  });
}

/** Entwurf verwerfen. Der erste Entwurf bleibt, sonst hätte das Thema gar keinen Inhalt. */
export async function discardDraft(db: AppDatabase, ctx: TenantContext, topicId: string): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    if (!(await publishedVersion(tx, topicId))) return NOT_FOUND;
    const [draft] = await tx
      .delete(trainingVersions)
      .where(draftOf(topicId))
      .returning({ id: trainingVersions.id, packageId: trainingVersions.packageId });
    if (!draft) return done;
    await releasePackage(tx, draft.packageId);
    await writeAudit(tx, { action: "delete", entityType: "training_content", entityId: draft.id });
    return done;
  });
}

/** Veröffentlichen: ab jetzt lernen alle diesen Inhalt. Laufende Nachweise behalten ihren. */
export async function publishDraft(
  db: AppDatabase,
  ctx: TenantContext,
  topicId: string,
  revision: number,
): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [draft] = await tx.select().from(trainingVersions).where(draftOf(topicId)).for("update");
    if (!draft || draft.revision !== revision) return STALE;
    const missing = missingForPublish({ ...draft, packageReady: await packageReady(tx, draft.packageId) });
    if (missing.length > 0) return { ok: false, message: `Es fehlt noch: ${missing.join(", ")}.` };
    await tx
      .update(trainingVersions)
      .set({
        publishedAt: sql`now()`,
        // Nur behalten, was zur gewählten Art gehört.
        ...(draft.kind === "quiz" ? { packageId: null } : { questions: [] }),
      })
      .where(eq(trainingVersions.id, draft.id));
    if (draft.kind === "quiz") await releasePackage(tx, draft.packageId);
    await writeAudit(tx, {
      action: "update",
      entityType: "training_content",
      entityId: draft.id,
      details: { published: true },
    });
    return done;
  });
}

// --- SCORM-Pakete ---

async function packageReady(tx: TenantTx, packageId: string | null): Promise<boolean> {
  if (!packageId) return false;
  const [row] = await tx
    .select({ status: trainingPackages.status })
    .from(trainingPackages)
    .where(eq(trainingPackages.id, packageId));
  return row?.status === "ready";
}

/** Paket zum Löschen vormerken, wenn kein Inhalt mehr darauf verweist. Dateien löscht der Job. */
async function releasePackage(tx: TenantTx, packageId: string | null): Promise<void> {
  if (!packageId) return;
  const [used] = await tx
    .select({ id: trainingVersions.id })
    .from(trainingVersions)
    .where(eq(trainingVersions.packageId, packageId))
    .limit(1);
  if (used) return;
  await tx.update(trainingPackages).set({ status: "deleting" }).where(eq(trainingPackages.id, packageId));
}

/** Upload beginnen. Bleibt er liegen, räumt der Job ihn nach einem Tag weg. */
export async function beginPackage(
  db: AppDatabase,
  ctx: TenantContext,
  topicId: string,
  byteSize: number,
): Promise<Result<{ packageId: string }>> {
  authorize(ctx, "training.manage");
  if (byteSize > MAX_PACKAGE_BYTES) {
    return { ok: false, message: "Das Paket ist zu groß. Erlaubt sind höchstens 150 MB." };
  }
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [draft] = await tx
      .select({ id: trainingVersions.id })
      .from(trainingVersions)
      .where(draftOf(topicId));
    if (!draft) return NOT_FOUND;
    const [row] = await tx
      .insert(trainingPackages)
      .values({ tenantId: ctx.tenantId, byteSize })
      .returning({ id: trainingPackages.id });
    if (!row) throw new Error("Paket nicht angelegt");
    return { ok: true, data: { packageId: row.id } };
  });
}

/** Größe eines laufenden Uploads; `null`, wenn er nicht (mehr) läuft. */
export async function pendingPackageSize(
  db: AppDatabase,
  ctx: TenantContext,
  packageId: string,
): Promise<number | null> {
  authorize(ctx, "training.manage");
  const [row] = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .select({ byteSize: trainingPackages.byteSize })
      .from(trainingPackages)
      .where(and(eq(trainingPackages.id, packageId), eq(trainingPackages.status, "uploading"))),
  );
  return row?.byteSize ?? null;
}

/** Ausgepacktes Paket dem Entwurf zuordnen; ein früheres Paket des Entwurfs wird aussortiert. */
export async function attachPackage(
  db: AppDatabase,
  ctx: TenantContext,
  input: { topicId: string; packageId: string; title: string; launch: string; fileCount: number },
): Promise<Result<{ revision: number }>> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [draft] = await tx.select().from(trainingVersions).where(draftOf(input.topicId)).for("update");
    if (!draft) return NOT_FOUND;
    const ready = await tx
      .update(trainingPackages)
      .set({ status: "ready", title: input.title, launchPath: input.launch, fileCount: input.fileCount })
      .where(and(eq(trainingPackages.id, input.packageId), eq(trainingPackages.status, "uploading")))
      .returning({ id: trainingPackages.id });
    if (ready.length === 0)
      return { ok: false, message: "Dieser Upload läuft nicht mehr. Bitte noch einmal." };
    await tx
      .update(trainingVersions)
      .set({ kind: "scorm", packageId: input.packageId, revision: draft.revision + 1 })
      .where(eq(trainingVersions.id, draft.id));
    await releasePackage(tx, draft.packageId);
    await writeAudit(tx, { action: "create", entityType: "training_package", entityId: input.packageId });
    return { ok: true, data: { revision: draft.revision + 1 } };
  });
}

/** Unbrauchbares Paket aussortieren. */
export async function rejectPackage(db: AppDatabase, ctx: TenantContext, packageId: string): Promise<void> {
  authorize(ctx, "training.manage");
  await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .update(trainingPackages)
      .set({ status: "deleting" })
      .where(and(eq(trainingPackages.id, packageId), eq(trainingPackages.status, "uploading"))),
  );
}
