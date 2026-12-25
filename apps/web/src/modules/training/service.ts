import { authorize, can } from "@malerhub/auth";
import {
  type AppDatabase,
  type TenantContext,
  type TenantTx,
  tenants,
  trainingAssignments,
  trainingPackages,
  trainingQuestions,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  trainingVersions,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type * as z from "zod";
import type { Result } from "@/lib/result";
import { withModule } from "@/server/module-guard";
import {
  type answerInput,
  type assignInput,
  gradeQuiz,
  type inquiryInput,
  MODULE_ID,
  type QuizMistake,
  type SignatureInput,
  talkCounts,
  type talkInput,
  today,
  toPublicQuestion,
} from "./domain";
import { publishedVersion, type TrainingRow, trainingRows } from "./queries";

/**
 * Unterweisungen: lernen und unterschreiben (jede Person für sich), Gespräche und Rückfragen
 * (Unterweisende), Zuweisung, Übersicht und Nachweise (Büro). Gespeichert wird nur „bestanden am“, nie
 * Punkte, Versuche oder Dauer (ADR 0035). Themen und Inhalte: `content.ts`.
 */

const done = { ok: true, data: undefined } as const;
const NOT_ASSIGNED = { ok: false, message: "Diese Unterweisung ist Ihnen nicht zugewiesen." } as const;
const CHANGED = {
  ok: false,
  message: "Der Inhalt wurde inzwischen erneuert. Bitte die Seite neu laden.",
} as const;

// --- Eigene Unterweisungen (jede Person) ---

export interface OwnRecord {
  id: string;
  title: string;
  signedAt: Date;
  cancelled: boolean;
}

export async function myTrainings(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<{ rows: TrainingRow[]; records: OwnRecord[] }> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await trainingRows(tx, today(now), { userId: ctx.userId });
    const records = await tx
      .select({
        id: trainingRecords.id,
        title: trainingVersions.title,
        signedAt: trainingRecords.signedAt,
        cancelledAt: trainingRecords.cancelledAt,
      })
      .from(trainingRecords)
      .innerJoin(trainingVersions, eq(trainingVersions.id, trainingRecords.versionId))
      .where(and(eq(trainingRecords.userId, ctx.userId), isNotNull(trainingRecords.signedAt)))
      .orderBy(desc(trainingRecords.signedAt));
    return {
      rows,
      records: records.flatMap(({ signedAt, cancelledAt, ...r }) =>
        signedAt ? [{ ...r, signedAt, cancelled: cancelledAt !== null }] : [],
      ),
    };
  });
}

/** Ein eigenes Thema zum Lernen. Fragen ohne richtige Antworten; `null` ohne Zuweisung oder Inhalt. */
export async function myTraining(db: AppDatabase, ctx: TenantContext, topicId: string, now = new Date()) {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [row] = await trainingRows(tx, today(now), { userId: ctx.userId, topicId });
    const version = await publishedVersion(tx, topicId);
    if (!row || !version) return null;
    const [topic] = await tx
      .select({ videoUrl: trainingTopics.videoUrl, talkRequired: trainingTopics.talkRequired })
      .from(trainingTopics)
      .where(eq(trainingTopics.id, topicId));
    const [pkg] = version.packageId
      ? await tx
          .select({ launchPath: trainingPackages.launchPath })
          .from(trainingPackages)
          .where(eq(trainingPackages.id, version.packageId))
      : [];
    const inquiries = await tx
      .select({
        id: trainingQuestions.id,
        body: trainingQuestions.body,
        answer: trainingQuestions.answer,
        resolvedAt: trainingQuestions.resolvedAt,
        createdAt: trainingQuestions.createdAt,
      })
      .from(trainingQuestions)
      .where(and(eq(trainingQuestions.userId, ctx.userId), eq(trainingQuestions.topicId, topicId)))
      .orderBy(asc(trainingQuestions.createdAt));
    return {
      row,
      videoUrl: topic?.videoUrl ?? null,
      talkRequired: topic?.talkRequired ?? true,
      version: {
        id: version.id,
        kind: version.kind,
        body: version.body,
        questions: version.questions.map(toPublicQuestion),
        package:
          version.packageId && pkg?.launchPath ? { id: version.packageId, launchPath: pkg.launchPath } : null,
      },
      inquiries,
    };
  });
}

/** Aktueller Inhalt, wenn die Person ihn gerade lernen soll. */
async function learnable(tx: TenantTx, ctx: TenantContext, topicId: string, versionId: string, day: string) {
  const [row] = await trainingRows(tx, day, { userId: ctx.userId, topicId });
  const version = await publishedVersion(tx, topicId);
  if (!row || !version) return { failure: NOT_ASSIGNED };
  if (version.id !== versionId) return { failure: CHANGED };
  // Schon bestanden (zweimal gesendet) oder noch gültig: nichts zu speichern.
  return { version, needed: row.state === "learn" };
}

/** „Bestanden“ festhalten: nur der Zeitpunkt, höchstens ein offener Nachweis je Thema. */
async function recordPassed(tx: TenantTx, ctx: TenantContext, topicId: string, versionId: string) {
  const [topic] = await tx
    .select({ talkRequired: trainingTopics.talkRequired, paperRequired: trainingTopics.paperRequired })
    .from(trainingTopics)
    .where(eq(trainingTopics.id, topicId));
  if (!topic) return;
  const [record] = await tx
    .insert(trainingRecords)
    .values({ tenantId: ctx.tenantId, userId: ctx.userId, topicId, versionId, ...topic })
    .onConflictDoNothing()
    .returning({ id: trainingRecords.id });
  if (record) await writeAudit(tx, { action: "create", entityType: "training_record", entityId: record.id });
}

/** Quiz auswerten (nur auf dem Server). Falsche Antworten kommen mit Erklärung zurück, gespeichert wird davon nichts. */
export async function submitQuiz(
  db: AppDatabase,
  ctx: TenantContext,
  input: { topicId: string; versionId: string; answers: number[][] },
  now = new Date(),
): Promise<Result<{ mistakes: QuizMistake[] }>> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const { version, needed, failure } = await learnable(tx, ctx, input.topicId, input.versionId, today(now));
    if (failure) return failure;
    if (version.kind !== "quiz") return CHANGED;
    const mistakes = gradeQuiz(version.questions, input.answers);
    if (mistakes.length === 0 && needed) await recordPassed(tx, ctx, input.topicId, version.id);
    return { ok: true, data: { mistakes } };
  });
}

/**
 * SCORM-Paket abgeschlossen. Den Lernstand meldet das Paket im Browser, er lässt sich nicht prüfen
 * (ADR 0035); deshalb zählt bei wichtigen Themen das Gespräch.
 */
export async function completePackage(
  db: AppDatabase,
  ctx: TenantContext,
  input: { topicId: string; versionId: string },
  now = new Date(),
): Promise<Result> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const { version, needed, failure } = await learnable(tx, ctx, input.topicId, input.versionId, today(now));
    if (failure) return failure;
    if (version.kind !== "scorm") return CHANGED;
    if (needed) await recordPassed(tx, ctx, input.topicId, version.id);
    return done;
  });
}

/** Unterschreiben schließt den Nachweis ab. Ist ein Gespräch nötig, muss es vorher bestätigt sein. */
export async function signRecord(
  db: AppDatabase,
  ctx: TenantContext,
  topicId: string,
  signature: SignatureInput,
  now = new Date(),
): Promise<Result> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [row] = await trainingRows(tx, today(now), { userId: ctx.userId, topicId });
    if (row?.state === "talk") {
      return { ok: false, message: "Vor der Unterschrift muss das Gespräch bestätigt sein." };
    }
    if (row?.state !== "sign" || !row.openRecordId) {
      return {
        ok: false,
        message: "Hier gibt es gerade nichts zu unterschreiben. Bitte die Seite neu laden.",
      };
    }
    const rows = await tx
      .update(trainingRecords)
      .set({
        signedAt: sql`now()`,
        signatureKind: signature.kind,
        signaturePng: signature.kind === "drawn" ? signature.png : null,
        talkId: row.talk?.id ?? null,
      })
      .where(and(eq(trainingRecords.id, row.openRecordId), isNull(trainingRecords.signedAt)))
      .returning({ id: trainingRecords.id });
    if (rows.length > 0) {
      await writeAudit(tx, {
        action: "update",
        entityType: "training_record",
        entityId: row.openRecordId,
        details: { signed: true },
      });
    }
    return done;
  });
}

export async function askQuestion(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof inquiryInput>,
  now = new Date(),
): Promise<Result> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [row] = await trainingRows(tx, today(now), { userId: ctx.userId, topicId: input.topicId });
    if (!row) return NOT_ASSIGNED;
    await tx.insert(trainingQuestions).values({ tenantId: ctx.tenantId, userId: ctx.userId, ...input });
    return done;
  });
}

// --- Übersicht und Zuweisung ---

export async function overview(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<TrainingRow[]> {
  authorize(ctx, "training.view");
  return withModule(db, ctx, MODULE_ID, (tx) => trainingRows(tx, today(now)));
}

/** Personen und ihre Zuweisung zu einem Thema. */
export async function assignmentData(db: AppDatabase, ctx: TenantContext, topicId: string, now = new Date()) {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [topic] = await tx.select().from(trainingTopics).where(eq(trainingTopics.id, topicId));
    if (!topic) return null;
    const people = await tx
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(eq(users.status, "active"))
      .orderBy(asc(users.displayName));
    return {
      topic: { id: topic.id, title: topic.title, intervalMonths: topic.intervalMonths },
      published: (await publishedVersion(tx, topicId)) !== null,
      people,
      rows: await trainingRows(tx, today(now), { topicId }),
    };
  });
}

/** Personen zuweisen oder ihren Termin ändern. Der neue Termin gilt vor dem letzten Nachweis. */
export async function assign(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof assignInput>,
): Promise<Result<{ count: number }>> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    if (!(await publishedVersion(tx, input.topicId))) {
      return { ok: false, message: "Bitte zuerst den Inhalt des Themas veröffentlichen." };
    }
    const people = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, input.userIds), eq(users.status, "active")));
    if (people.length === 0) return { ok: false, message: "Bitte mindestens eine aktive Person wählen." };
    const plan = { dueOn: input.dueOn, intervalMonths: input.intervalMonths };
    await tx
      .insert(trainingAssignments)
      .values(people.map((p) => ({ tenantId: ctx.tenantId, userId: p.id, topicId: input.topicId, ...plan })))
      .onConflictDoUpdate({
        target: [trainingAssignments.userId, trainingAssignments.topicId],
        // Ohne Angabe bleibt ein eigener Abstand bestehen (z. B. 6 Monate unter 18).
        set: {
          dueOn: input.dueOn,
          ...(input.intervalMonths !== null && { intervalMonths: input.intervalMonths }),
          dueSetAt: sql`now()`,
        },
      });
    await writeAudit(tx, {
      action: "update",
      entityType: "training_assignment",
      entityId: input.topicId,
      details: { users: people.map((p) => p.id) },
    });
    return { ok: true, data: { count: people.length } };
  });
}

/** Zuweisung aufheben. Nachweise bleiben. */
export async function unassign(db: AppDatabase, ctx: TenantContext, assignmentId: string): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [row] = await tx
      .delete(trainingAssignments)
      .where(eq(trainingAssignments.id, assignmentId))
      .returning({ userId: trainingAssignments.userId, topicId: trainingAssignments.topicId });
    if (!row) return { ok: false, message: "Diese Zuweisung gibt es nicht mehr." };
    await writeAudit(tx, {
      action: "delete",
      entityType: "training_assignment",
      entityId: row.topicId,
      details: { users: [row.userId] },
    });
    return done;
  });
}

// --- Gespräche und Rückfragen (Unterweisende) ---

/** Wer noch ein Gespräch braucht oder schon eines hat, das noch nicht unterschrieben ist. Nie die eigene Zeile. */
export async function talkCandidates(db: AppDatabase, ctx: TenantContext, now = new Date()) {
  authorize(ctx, "training.instruct");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const required = await tx
      .select({ id: trainingTopics.id })
      .from(trainingTopics)
      .where(and(eq(trainingTopics.talkRequired, true), isNull(trainingTopics.archivedAt)));
    const topics = new Set(required.map((t) => t.id));
    return (await trainingRows(tx, today(now))).filter(
      (r) =>
        // `talk` auch, wenn das Thema inzwischen kein Gespräch mehr verlangt: der Nachweis tut es noch.
        (topics.has(r.topicId) || r.state === "talk") &&
        r.active &&
        r.state !== "done" &&
        r.userId !== ctx.userId,
    );
  });
}

/** Gespräch mit einer oder mehreren Personen bestätigen, immer im eigenen Namen. */
export async function confirmTalk(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof talkInput>,
  now = new Date(),
): Promise<Result<{ count: number }>> {
  authorize(ctx, "training.instruct");
  const day = today(now);
  if (input.heldOn > day) return { ok: false, message: "Das Gespräch kann nicht in der Zukunft liegen." };
  if (input.userIds.includes(ctx.userId)) {
    return { ok: false, message: "Das eigene Gespräch muss eine andere Person bestätigen." };
  }
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const waiting = (await trainingRows(tx, day, { topicId: input.topicId })).filter(
      (r) => input.userIds.includes(r.userId) && r.state !== "done" && !r.talk,
    );
    if (waiting.length === 0) {
      return { ok: false, message: "Für diese Personen ist gerade kein Gespräch offen. Bitte neu laden." };
    }
    const late = waiting.find((r) => !talkCounts(input.heldOn, r.last?.signedAt ?? null, day));
    if (late) {
      return {
        ok: false,
        message: `Das Gespräch mit ${late.displayName} muss nach der letzten Unterschrift und innerhalb eines Jahres gewesen sein.`,
      };
    }
    const [me] = await tx.select({ name: users.displayName }).from(users).where(eq(users.id, ctx.userId));
    const talks = await tx
      .insert(trainingTalks)
      .values(
        waiting.map((r) => ({
          tenantId: ctx.tenantId,
          userId: r.userId,
          topicId: input.topicId,
          heldOn: input.heldOn,
          instructorUserId: ctx.userId,
          instructorName: me?.name ?? "",
        })),
      )
      .onConflictDoNothing()
      .returning({ id: trainingTalks.id });
    if (talks.length === 0) {
      return {
        ok: false,
        message: "Für diesen Tag ist schon ein Gespräch gespeichert. Bitte anderen Tag wählen.",
      };
    }
    for (const talk of talks) {
      await writeAudit(tx, { action: "create", entityType: "training_talk", entityId: talk.id });
    }
    return { ok: true, data: { count: talks.length } };
  });
}

/** Eigene Bestätigung zurücknehmen, solange noch niemand darauf unterschrieben hat. */
export async function withdrawTalk(db: AppDatabase, ctx: TenantContext, talkId: string): Promise<Result> {
  authorize(ctx, "training.instruct");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [used] = await tx
      .select({ id: trainingRecords.id })
      .from(trainingRecords)
      .where(eq(trainingRecords.talkId, talkId))
      .limit(1);
    if (used) return { ok: false, message: "Darauf wurde schon unterschrieben. Das Büro kann stornieren." };
    const rows = await tx
      .delete(trainingTalks)
      .where(and(eq(trainingTalks.id, talkId), eq(trainingTalks.instructorUserId, ctx.userId)))
      .returning({ id: trainingTalks.id });
    if (rows.length === 0)
      return { ok: false, message: "Nur eigene Bestätigungen lassen sich zurücknehmen." };
    await writeAudit(tx, { action: "delete", entityType: "training_talk", entityId: talkId });
    return done;
  });
}

/** Anzahl für die Reiter: wartende Gespräche und offene Rückfragen. Ohne das Recht dazu 0. */
export async function openForInstructor(db: AppDatabase, ctx: TenantContext) {
  if (!can(ctx, "training.instruct")) return { talks: 0, inquiries: 0 };
  const talks = (await talkCandidates(db, ctx)).filter((r) => r.state === "talk").length;
  return { talks, inquiries: (await openInquiries(db, ctx)).length };
}

/** Offene Rückfragen, die älteste zuerst. */
export async function openInquiries(db: AppDatabase, ctx: TenantContext) {
  authorize(ctx, "training.instruct");
  return withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .select({
        id: trainingQuestions.id,
        body: trainingQuestions.body,
        createdAt: trainingQuestions.createdAt,
        displayName: users.displayName,
        title: trainingTopics.title,
      })
      .from(trainingQuestions)
      .innerJoin(users, eq(users.id, trainingQuestions.userId))
      .innerJoin(trainingTopics, eq(trainingTopics.id, trainingQuestions.topicId))
      .where(isNull(trainingQuestions.resolvedAt))
      .orderBy(asc(trainingQuestions.createdAt)),
  );
}

/** Rückfrage klären: mit Antwort in der App oder ohne (persönlich besprochen). */
export async function answerInquiry(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof answerInput>,
): Promise<Result> {
  authorize(ctx, "training.instruct");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .update(trainingQuestions)
      .set({ answer: input.answer, resolvedAt: sql`now()` })
      .where(and(eq(trainingQuestions.id, input.id), isNull(trainingQuestions.resolvedAt)))
      .returning({ id: trainingQuestions.id });
    if (rows.length === 0) return { ok: false, message: "Diese Rückfrage ist schon geklärt." };
    await writeAudit(tx, { action: "update", entityType: "training_question", entityId: input.id });
    return done;
  });
}

// --- Nachweise ---

export interface StoredRecord {
  id: string;
  displayName: string;
  title: string;
  signedAt: Date;
  paperMissing: boolean;
  cancelled: boolean;
}

/** Alle gespeicherten Nachweise, auch ältere, aufgehobene Zuweisungen und archivierte Themen. */
export async function storedRecords(db: AppDatabase, ctx: TenantContext): Promise<StoredRecord[]> {
  authorize(ctx, "training.view");
  const rows = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .select({
        id: trainingRecords.id,
        displayName: users.displayName,
        title: trainingVersions.title,
        signedAt: trainingRecords.signedAt,
        paperRequired: trainingRecords.paperRequired,
        paperFiledOn: trainingRecords.paperFiledOn,
        cancelledAt: trainingRecords.cancelledAt,
      })
      .from(trainingRecords)
      .innerJoin(users, eq(users.id, trainingRecords.userId))
      .innerJoin(trainingVersions, eq(trainingVersions.id, trainingRecords.versionId))
      .where(isNotNull(trainingRecords.signedAt))
      .orderBy(desc(trainingRecords.signedAt)),
  );
  return rows.flatMap(({ signedAt, paperRequired, paperFiledOn, cancelledAt, ...r }) =>
    signedAt
      ? [
          {
            ...r,
            signedAt,
            cancelled: cancelledAt !== null,
            paperMissing: paperRequired && paperFiledOn === null && cancelledAt === null,
          },
        ]
      : [],
  );
}

/** Unterschriebene Papierliste ist abgelegt. */
export async function filePaper(
  db: AppDatabase,
  ctx: TenantContext,
  recordId: string,
  now = new Date(),
): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .update(trainingRecords)
      .set({ paperFiledOn: today(now) })
      .where(and(eq(trainingRecords.id, recordId), isNull(trainingRecords.paperFiledOn)))
      .returning({ id: trainingRecords.id });
    if (rows.length === 0) return { ok: false, message: "Für diesen Nachweis ist nichts mehr abzulegen." };
    await writeAudit(tx, {
      action: "update",
      entityType: "training_record",
      entityId: recordId,
      details: { fields: ["paper_filed_on"] },
    });
    return done;
  });
}

/** Fehlerhaften Nachweis stornieren. Er bleibt gekennzeichnet erhalten, die Unterweisung ist wieder offen. */
export async function cancelRecord(db: AppDatabase, ctx: TenantContext, recordId: string): Promise<Result> {
  authorize(ctx, "training.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .update(trainingRecords)
      .set({ cancelledAt: sql`now()` })
      .where(and(eq(trainingRecords.id, recordId), isNull(trainingRecords.cancelledAt)))
      .returning({ id: trainingRecords.id });
    if (rows.length === 0) return { ok: false, message: "Dieser Nachweis ist schon storniert." };
    await writeAudit(tx, {
      action: "update",
      entityType: "training_record",
      entityId: recordId,
      details: { cancelled: true },
    });
    return done;
  });
}

async function tenantName(tx: TenantTx): Promise<string> {
  const [tenant] = await tx.select({ name: tenants.name }).from(tenants);
  return tenant?.name ?? "";
}

/** Übersicht als PDF (protokolliert). */
export async function exportOverview(db: AppDatabase, ctx: TenantContext, now = new Date()) {
  authorize(ctx, "training.view");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await trainingRows(tx, today(now));
    await writeAudit(tx, {
      action: "export",
      entityType: "training_report",
      details: { assignments: rows.length },
    });
    return { rows, tenantName: await tenantName(tx) };
  });
}

/** Teilnehmerliste eines Themas zum Ausdrucken und Unterschreiben: alle, die gerade offen sind. */
export async function exportSignatureList(
  db: AppDatabase,
  ctx: TenantContext,
  topicId: string,
  now = new Date(),
) {
  authorize(ctx, "training.view");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const version = await publishedVersion(tx, topicId);
    if (!version) return null;
    const rows = (await trainingRows(tx, today(now), { topicId })).filter(
      (r) => r.active && (r.state !== "done" || r.last?.paperMissing),
    );
    await writeAudit(tx, {
      action: "export",
      entityType: "training_report",
      entityId: topicId,
      details: { people: rows.length },
    });
    return { title: version.title, body: version.body, rows, tenantName: await tenantName(tx) };
  });
}

/** Einzelner Nachweis mit Unterschrift: der eigene immer, fremde nur mit dem Recht zum Sehen. */
export async function exportRecord(db: AppDatabase, ctx: TenantContext, recordId: string) {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const [row] = await tx
      .select({
        id: trainingRecords.id,
        userId: trainingRecords.userId,
        displayName: users.displayName,
        title: trainingVersions.title,
        body: trainingVersions.body,
        kind: trainingVersions.kind,
        passedAt: trainingRecords.passedAt,
        signedAt: trainingRecords.signedAt,
        signatureKind: trainingRecords.signatureKind,
        signaturePng: trainingRecords.signaturePng,
        paperRequired: trainingRecords.paperRequired,
        paperFiledOn: trainingRecords.paperFiledOn,
        cancelledAt: trainingRecords.cancelledAt,
        talkOn: trainingTalks.heldOn,
        instructorName: trainingTalks.instructorName,
      })
      .from(trainingRecords)
      .innerJoin(users, eq(users.id, trainingRecords.userId))
      .innerJoin(trainingVersions, eq(trainingVersions.id, trainingRecords.versionId))
      .leftJoin(trainingTalks, eq(trainingTalks.id, trainingRecords.talkId))
      .where(eq(trainingRecords.id, recordId));
    if (!row?.signedAt || (row.userId !== ctx.userId && !can(ctx, "training.view"))) return null;
    await writeAudit(tx, { action: "export", entityType: "training_record", entityId: recordId });
    return { ...row, signedAt: row.signedAt, tenantName: await tenantName(tx) };
  });
}
