import {
  type TenantTx,
  trainingAssignments,
  trainingPackages,
  trainingQuestions,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  trainingVersions,
  users,
} from "@malerhub/db";
import { and, eq, exists, gt, inArray, isNotNull, isNull, lt, max, notExists, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import type { FileStorage } from "@/server/storage/types";
import { NOTIFY_WINDOW_MS, notifyPeople, OFFICE } from "../notify";
import { addDays, leadDays, MODULE_ID, nextDue, talkCounts, today } from "./domain";
import { deletePackageFiles, packagePrefix } from "./packages";

/**
 * Job „Unterweisungen“ (pg-boss, nach einer Zuweisung oder Antwort und alle 30 Minuten). Idempotent:
 * 1. Nur Betriebe mit eingeschaltetem Modul: fällige und überfällige Unterweisung, bestätigtes Gespräch und
 *    beantwortete Rückfrage je einmal per Push melden (erst vermerken, dann senden), dazu Admin und Büro
 *    über neue Rückfragen und offene Gespräche.
 * 2. Alle Betriebe: Löschfristen für Nachweise, Gespräche und Rückfragen, aussortierte Lernpakete.
 * Scheitert das Benachrichtigen, läuft das Löschen trotzdem.
 */
export interface TrainingJobDeps {
  jobs: JobsDatabase;
  storage: FileStorage;
  push: PushSender | null;
  now?: () => Date;
}

export interface TrainingTickSummary {
  tenants: number;
  notified: number;
  /** Neue Rückfragen und offene Gespräche, über die das Büro informiert wurde. */
  officeNotified: number;
  pushed: number;
  /** Gelöschte Nachweise, Gespräche und Rückfragen. */
  deleted: number;
  packagesDeleted: number;
}

const url = "/unterweisungen";
/** Ohne Thema und Inhalt: Pushes laufen über fremde Dienste. */
export const MESSAGES = {
  overdue: {
    title: "Erinnerung: Unterweisung",
    body: "Eine Unterweisung ist überfällig. Bitte heute erledigen.",
    url,
  },
  due: { title: "Neue Unterweisung", body: "Eine Unterweisung wartet auf Sie.", url },
  answer: { title: "Antwort auf Ihre Rückfrage", body: "Es gibt eine Antwort zu Ihrer Unterweisung.", url },
  sign: {
    title: "Unterweisung unterschreiben",
    body: "Das Gespräch ist bestätigt. Bitte noch unterschreiben.",
    url,
    tag: "training-sign",
  },
} satisfies Record<string, PushMessage>;
type MessageKind = keyof typeof MESSAGES;
/** Je Person höchstens eine Nachricht pro Lauf: die wichtigste. */
const PRIORITY: MessageKind[] = ["overdue", "sign", "due", "answer"];

/** An alle, die unterweisen: neue Rückfragen und Personen, die auf das Gespräch warten. Nur Anzahlen. */
export const OFFICE_MESSAGE = (questions: number, talks: number): PushMessage => {
  if (questions > 0 && talks > 0)
    return {
      title: "Unterweisungen: neue Aufgaben",
      body: "Es gibt neue Rückfragen und offene Gespräche.",
      url,
      tag: "training-instruct",
    };
  if (questions > 0)
    return {
      title: "Neue Rückfrage",
      body:
        questions === 1
          ? "Es gibt eine neue Rückfrage zu einer Unterweisung."
          : `Es gibt ${questions} neue Rückfragen zu Unterweisungen.`,
      url: `${url}/rueckfragen`,
    };
  return {
    title: "Gespräch zur Unterweisung",
    body:
      talks === 1
        ? "Eine Person wartet auf das Gespräch zur Unterweisung."
        : `${talks} Gespräche zu Unterweisungen stehen an.`,
    url: `${url}/gespraech`,
  };
};

export async function runTrainingTick(deps: TrainingJobDeps): Promise<TrainingTickSummary> {
  const summary: TrainingTickSummary = {
    tenants: 0,
    notified: 0,
    officeNotified: 0,
    pushed: 0,
    deleted: 0,
    packagesDeleted: 0,
  };
  const now = deps.now?.() ?? new Date();
  const withModule = new Set(await deps.jobs.activeTenants(MODULE_ID));
  let failed = 0;
  for (const tenantId of await deps.jobs.allTenants()) {
    let ok = true;
    for (const step of [
      async () => {
        if (withModule.has(tenantId)) await notifyTenant(deps, tenantId, now, summary);
      },
      async () => {
        summary.deleted += await deps.jobs.withTenant(tenantId, deleteExpired);
      },
      () => deletePackages(deps, tenantId, summary),
    ]) {
      try {
        await step();
      } catch (error) {
        ok = false;
        // Nur ID des Betriebs und Fehlerart, keine Inhalte.
        console.error(`Unterweisungen: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`);
      }
    }
    if (ok) summary.tenants++;
    else failed++;
  }
  if (failed > 0) throw new Error(`Unterweisungen: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}

async function notifyTenant(
  deps: TrainingJobDeps,
  tenantId: string,
  now: Date,
  summary: TrainingTickSummary,
): Promise<void> {
  const { messages, questions, talks } = await deps.jobs.withTenant(tenantId, async (tx) => ({
    ...(await claimOfficeNotices(tx, now)),
    messages: await claimMessages(tx, now),
  }));
  summary.notified += messages.size;
  summary.officeNotified += questions.length + talks.length;
  // Eigene Unterweisungen sind Pflicht und nicht abschaltbar, warten aber die Ruhezeit ab (ADR 0029).
  if (messages.size > 0) {
    summary.pushed += await notifyPeople(
      deps,
      tenantId,
      { ids: [...messages.keys()] },
      { now, messageFor: ({ id }) => MESSAGES[messages.get(id) ?? "due"] },
    );
  }
  if (questions.length + talks.length > 0) {
    // Niemand bestätigt das eigene Gespräch: Eigenes zählt nicht mit.
    const others = (ids: readonly string[], id: string) => ids.filter((userId) => userId !== id).length;
    summary.pushed += await notifyPeople(deps, tenantId, OFFICE, {
      topic: "training-instruct",
      now,
      messageFor: ({ id }) => {
        const [q, k] = [others(questions, id), others(talks, id)];
        return q + k > 0 ? OFFICE_MESSAGE(q, k) : null;
      },
    });
  }
}

/** Gültiges Gespräch, das noch zu keinem Nachweis gehört: Damit kann die Person unterschreiben. */
async function talkHeld(tx: TenantTx, userId: string, topicId: string, day: string): Promise<boolean> {
  const own = <T extends { userId: AnyPgColumn; topicId: AnyPgColumn }>(table: T) =>
    and(eq(table.userId, userId), eq(table.topicId, topicId));
  const records = await tx
    .select({ talkId: trainingRecords.talkId, signedAt: trainingRecords.signedAt })
    .from(trainingRecords)
    .where(and(own(trainingRecords), isNull(trainingRecords.cancelledAt)));
  const talks = await tx
    .select({ id: trainingTalks.id, heldOn: trainingTalks.heldOn })
    .from(trainingTalks)
    .where(own(trainingTalks));
  const signed = records.flatMap((r) => (r.signedAt ? [r.signedAt.getTime()] : []));
  const last = signed.length > 0 ? new Date(Math.max(...signed)) : null;
  return talks.some((k) => !records.some((r) => r.talkId === k.id) && talkCounts(k.heldOn, last, day));
}

/** Aktive Zuweisung eines nicht archivierten Themas (sonst ist nichts zu tun). */
const stillAssigned = (tx: TenantTx) =>
  exists(
    tx
      .select({ id: trainingAssignments.id })
      .from(trainingAssignments)
      .innerJoin(trainingTopics, eq(trainingTopics.id, trainingAssignments.topicId))
      .innerJoin(users, eq(users.id, trainingAssignments.userId))
      .where(
        and(
          eq(trainingAssignments.userId, trainingRecords.userId),
          eq(trainingAssignments.topicId, trainingRecords.topicId),
          isNull(trainingTopics.archivedAt),
          eq(users.status, "active"),
        ),
      ),
  );

/** Vermerkt neue Rückfragen und offene Gespräche. Je Eintrag die ID der Person, um die es geht. */
async function claimOfficeNotices(
  tx: TenantTx,
  now: Date,
): Promise<{ questions: string[]; talks: string[] }> {
  const since = new Date(now.getTime() - NOTIFY_WINDOW_MS);
  const questions = await tx
    .update(trainingQuestions)
    .set({ officeNotifiedAt: now })
    .where(
      and(
        isNull(trainingQuestions.officeNotifiedAt),
        isNull(trainingQuestions.resolvedAt),
        gt(trainingQuestions.createdAt, since),
      ),
    )
    .returning({ userId: trainingQuestions.userId });

  const passed = await tx
    .select({
      id: trainingRecords.id,
      userId: trainingRecords.userId,
      topicId: trainingRecords.topicId,
    })
    .from(trainingRecords)
    .where(
      and(
        eq(trainingRecords.talkRequired, true),
        isNull(trainingRecords.signedAt),
        isNull(trainingRecords.cancelledAt),
        isNull(trainingRecords.talkNotifiedAt),
        gt(trainingRecords.passedAt, since),
        stillAssigned(tx),
      ),
    );
  const waiting: string[] = [];
  for (const r of passed) if (!(await talkHeld(tx, r.userId, r.topicId, today(now)))) waiting.push(r.id);
  const talks =
    waiting.length === 0
      ? []
      : await tx
          .update(trainingRecords)
          .set({ talkNotifiedAt: now })
          .where(and(inArray(trainingRecords.id, waiting), isNull(trainingRecords.talkNotifiedAt)))
          .returning({ userId: trainingRecords.userId });
  return { questions: questions.map((r) => r.userId), talks: talks.map((r) => r.userId) };
}

/** Vermerkt fällige Hinweise und gibt je Person die wichtigste Nachricht zurück. */
async function claimMessages(tx: TenantTx, now: Date): Promise<Map<string, MessageKind>> {
  const day = today(now);
  const messages = new Map<string, MessageKind>();
  const want = (userId: string, kind: MessageKind) => {
    const current = messages.get(userId);
    if (!current || PRIORITY.indexOf(kind) < PRIORITY.indexOf(current)) messages.set(userId, kind);
  };

  const answered = await tx
    .update(trainingQuestions)
    .set({ answerNotifiedAt: now })
    .where(and(isNotNull(trainingQuestions.resolvedAt), isNull(trainingQuestions.answerNotifiedAt)))
    .returning({ userId: trainingQuestions.userId });
  for (const { userId } of answered) want(userId, "answer");

  // Gespräch bestätigt: melden, wenn nur noch die Unterschrift fehlt (Quiz oder Paket schon bestanden).
  const confirmed = await tx
    .update(trainingTalks)
    .set({ notifiedAt: now })
    .where(
      and(
        isNull(trainingTalks.notifiedAt),
        gt(trainingTalks.createdAt, new Date(now.getTime() - NOTIFY_WINDOW_MS)),
      ),
    )
    .returning({ userId: trainingTalks.userId, topicId: trainingTalks.topicId });
  for (const { userId, topicId } of confirmed) {
    const [open] = await tx
      .select({ id: trainingRecords.id })
      .from(trainingRecords)
      .where(
        and(
          eq(trainingRecords.userId, userId),
          eq(trainingRecords.topicId, topicId),
          eq(trainingRecords.talkRequired, true),
          isNull(trainingRecords.signedAt),
          isNull(trainingRecords.cancelledAt),
          stillAssigned(tx),
        ),
      );
    if (open) want(userId, "sign");
  }

  const lastSigned = await tx
    .select({
      userId: trainingRecords.userId,
      topicId: trainingRecords.topicId,
      signedAt: max(trainingRecords.signedAt),
    })
    .from(trainingRecords)
    .where(isNull(trainingRecords.cancelledAt))
    .groupBy(trainingRecords.userId, trainingRecords.topicId);
  const signedAt = new Map(lastSigned.map((r) => [`${r.userId}/${r.topicId}`, r.signedAt]));

  // Nur aktive Personen und Themen mit veröffentlichtem Inhalt.
  const assignments = await tx
    .select({
      id: trainingAssignments.id,
      userId: trainingAssignments.userId,
      topicId: trainingAssignments.topicId,
      dueOn: trainingAssignments.dueOn,
      dueSetAt: trainingAssignments.dueSetAt,
      own: trainingAssignments.intervalMonths,
      topic: trainingTopics.intervalMonths,
      notifiedFor: trainingAssignments.notifiedFor,
      remindedFor: trainingAssignments.remindedFor,
    })
    .from(trainingAssignments)
    .innerJoin(trainingTopics, eq(trainingTopics.id, trainingAssignments.topicId))
    .innerJoin(users, eq(users.id, trainingAssignments.userId))
    .where(
      and(
        eq(users.status, "active"),
        isNull(trainingTopics.archivedAt),
        inArray(
          trainingTopics.id,
          tx
            .select({ id: trainingVersions.topicId })
            .from(trainingVersions)
            .where(isNotNull(trainingVersions.publishedAt)),
        ),
      ),
    );
  for (const a of assignments) {
    const lastSignedAt = signedAt.get(`${a.userId}/${a.topicId}`) ?? null;
    const intervalMonths = a.own ?? a.topic;
    const due = nextDue({
      dueOn: a.dueOn,
      dueSetAt: a.dueSetAt,
      intervalMonths,
      lastSignedAt,
    });
    if (lastSignedAt && due > addDays(day, leadDays(intervalMonths))) continue;
    const overdue = due < day;
    if ((overdue ? a.remindedFor : a.notifiedFor) === due) continue;
    const column = overdue ? trainingAssignments.remindedFor : trainingAssignments.notifiedFor;
    const claimed = await tx
      .update(trainingAssignments)
      .set(overdue ? { remindedFor: due, notifiedFor: due } : { notifiedFor: due })
      .where(and(eq(trainingAssignments.id, a.id), sql`${column} is distinct from ${due}`))
      .returning({ id: trainingAssignments.id });
    if (claimed.length === 0) continue;
    want(a.userId, overdue ? "overdue" : "due");
  }
  return messages;
}

/**
 * Löschfristen (docs/privacy.md): Nachweise und Gespräche bis Ende des dritten Jahres, nie
 * unterschriebene nach einem Jahr, Rückfragen 30 Tage nach der Klärung. Die Policies erlauben nichts Jüngeres.
 */
async function deleteExpired(tx: TenantTx): Promise<number> {
  // Erster Tag des laufenden Jahres minus drei Jahre: älter heißt, das dritte Folgejahr ist vorbei.
  const limit = sql`date_trunc('year', now() at time zone 'Europe/Berlin') - interval '3 years'`;
  const records = await tx
    .delete(trainingRecords)
    .where(
      or(
        sql`${trainingRecords.signedAt} at time zone 'Europe/Berlin' < ${limit}`,
        and(isNull(trainingRecords.signedAt), sql`${trainingRecords.passedAt} < now() - interval '1 year'`),
      ),
    )
    .returning({ id: trainingRecords.id });
  const talks = await tx
    .delete(trainingTalks)
    .where(
      and(
        sql`${trainingTalks.heldOn} < (${limit})::date`,
        notExists(
          tx
            .select({ id: trainingRecords.id })
            .from(trainingRecords)
            .where(eq(trainingRecords.talkId, trainingTalks.id)),
        ),
      ),
    )
    .returning({ id: trainingTalks.id });
  const questions = await tx
    .delete(trainingQuestions)
    .where(sql`${trainingQuestions.resolvedAt} < now() - interval '30 days'`)
    .returning({ id: trainingQuestions.id });
  return records.length + talks.length + questions.length;
}

/** Aussortierte Pakete und abgebrochene Uploads: erst alle Dateien, dann die Zeile. */
async function deletePackages(
  deps: TrainingJobDeps,
  tenantId: string,
  summary: TrainingTickSummary,
): Promise<void> {
  const rows = await deps.jobs.withTenant(tenantId, (tx) =>
    tx
      .select({ id: trainingPackages.id })
      .from(trainingPackages)
      .where(
        or(
          eq(trainingPackages.status, "deleting"),
          and(
            eq(trainingPackages.status, "uploading"),
            lt(trainingPackages.createdAt, sql`now() - interval '1 day'`),
          ),
        ),
      ),
  );
  for (const { id } of rows) {
    await deletePackageFiles(deps.storage, packagePrefix(tenantId, id));
    await deps.jobs.withTenant(tenantId, (tx) =>
      tx.delete(trainingPackages).where(eq(trainingPackages.id, id)),
    );
    summary.packagesDeleted++;
  }
}
