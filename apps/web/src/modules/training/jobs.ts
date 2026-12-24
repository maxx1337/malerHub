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
import { and, eq, inArray, isNotNull, isNull, lt, max, notExists, or, sql } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import type { FileStorage } from "@/server/storage/types";
import { pushToSubscriptions, subscriptionsFor } from "../job-push";
import { holdQuiet } from "../quiet-hours";
import { addDays, leadDays, MODULE_ID, nextDue, today } from "./domain";
import { deletePackageFiles, packagePrefix } from "./packages";

/**
 * Job „Unterweisungen“ (pg-boss, nach einer Zuweisung oder Antwort und alle 30 Minuten). Idempotent:
 * 1. Nur Betriebe mit eingeschaltetem Modul: fällige Unterweisung, überfällige Unterweisung und
 *    beantwortete Rückfrage je einmal per Push melden (erst vermerken, dann senden).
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
} satisfies Record<string, PushMessage>;
type MessageKind = keyof typeof MESSAGES;

export async function runTrainingTick(deps: TrainingJobDeps): Promise<TrainingTickSummary> {
  const summary: TrainingTickSummary = { tenants: 0, notified: 0, pushed: 0, deleted: 0, packagesDeleted: 0 };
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
  const messages = await deps.jobs.withTenant(tenantId, (tx) => claimMessages(tx, now));
  summary.notified += messages.size;
  const { push } = deps;
  if (!push || messages.size === 0) return;
  // Unterweisungen sind Pflicht und nicht abschaltbar, warten aber die Ruhezeit ab (ADR 0029).
  const subs = await deps.jobs.withTenant(tenantId, async (tx) => {
    const people = await holdQuiet(
      tx,
      tenantId,
      [...messages.keys()].map((id) => ({ id })),
      now,
    );
    return subscriptionsFor(
      tx,
      people.map((p) => p.id),
    );
  });
  summary.pushed += await pushToSubscriptions(
    push,
    deps.jobs,
    tenantId,
    subs,
    (userId) => MESSAGES[messages.get(userId) ?? "due"],
  );
}

/** Vermerkt fällige Hinweise und gibt je Person die wichtigste Nachricht zurück. */
async function claimMessages(tx: TenantTx, now: Date): Promise<Map<string, MessageKind>> {
  const day = today(now);
  const messages = new Map<string, MessageKind>();

  const answered = await tx
    .update(trainingQuestions)
    .set({ answerNotifiedAt: now })
    .where(and(isNotNull(trainingQuestions.resolvedAt), isNull(trainingQuestions.answerNotifiedAt)))
    .returning({ userId: trainingQuestions.userId });
  for (const { userId } of answered) messages.set(userId, "answer");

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
    if (overdue || messages.get(a.userId) !== "overdue") messages.set(a.userId, overdue ? "overdue" : "due");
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
