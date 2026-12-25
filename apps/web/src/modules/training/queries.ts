import {
  type TenantTx,
  trainingAssignments,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  trainingVersions,
  users,
} from "@malerhub/db";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { nextDue, type TrainingState, talkCounts, trainingState } from "./domain";

/** Gemeinsame Abfragen der Unterweisungen. Welche Zeilen sichtbar sind, entscheidet RLS. */

export interface TrainingRow {
  assignmentId: string;
  userId: string;
  displayName: string;
  active: boolean;
  topicId: string;
  title: string;
  hazardous: boolean;
  intervalMonths: number;
  state: TrainingState;
  /** Nächste Fälligkeit. */
  dueOn: string;
  overdue: boolean;
  /** Bestanden, aber noch nicht unterschrieben. */
  openRecordId: string | null;
  /** Bestätigtes Gespräch, das für den nächsten Nachweis zählt. */
  talk: { id: string; heldOn: string; instructorName: string; instructorUserId: string | null } | null;
  /** Letzter gültiger, unterschriebener Nachweis. */
  last: { id: string; signedAt: Date; paperMissing: boolean } | null;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
}

/** Zuweisungen mit Stand, sortiert nach Person und Thema. Archivierte Themen fehlen. */
export async function trainingRows(
  tx: TenantTx,
  day: string,
  only: { userId?: string; topicId?: string } = {},
): Promise<TrainingRow[]> {
  const assignments = await tx
    .select({
      id: trainingAssignments.id,
      userId: trainingAssignments.userId,
      dueOn: trainingAssignments.dueOn,
      dueSetAt: trainingAssignments.dueSetAt,
      ownInterval: trainingAssignments.intervalMonths,
      displayName: users.displayName,
      status: users.status,
      topicId: trainingTopics.id,
      title: trainingTopics.title,
      hazardous: trainingTopics.hazardous,
      topicInterval: trainingTopics.intervalMonths,
    })
    .from(trainingAssignments)
    .innerJoin(trainingTopics, eq(trainingTopics.id, trainingAssignments.topicId))
    .innerJoin(users, eq(users.id, trainingAssignments.userId))
    .where(
      and(
        isNull(trainingTopics.archivedAt),
        only.userId ? eq(trainingAssignments.userId, only.userId) : undefined,
        only.topicId ? eq(trainingAssignments.topicId, only.topicId) : undefined,
      ),
    )
    .orderBy(asc(users.displayName), asc(trainingTopics.title));
  if (assignments.length === 0) return [];

  const records = await tx
    .select({
      id: trainingRecords.id,
      userId: trainingRecords.userId,
      topicId: trainingRecords.topicId,
      talkRequired: trainingRecords.talkRequired,
      paperRequired: trainingRecords.paperRequired,
      paperFiledOn: trainingRecords.paperFiledOn,
      signedAt: trainingRecords.signedAt,
      talkId: trainingRecords.talkId,
    })
    .from(trainingRecords)
    .where(
      and(
        isNull(trainingRecords.cancelledAt),
        only.userId ? eq(trainingRecords.userId, only.userId) : undefined,
        only.topicId ? eq(trainingRecords.topicId, only.topicId) : undefined,
      ),
    )
    .orderBy(desc(trainingRecords.signedAt));
  const talks = await tx
    .select({
      id: trainingTalks.id,
      userId: trainingTalks.userId,
      topicId: trainingTalks.topicId,
      heldOn: trainingTalks.heldOn,
      instructorName: trainingTalks.instructorName,
      instructorUserId: trainingTalks.instructorUserId,
    })
    .from(trainingTalks)
    .where(
      and(
        only.userId ? eq(trainingTalks.userId, only.userId) : undefined,
        only.topicId ? eq(trainingTalks.topicId, only.topicId) : undefined,
      ),
    )
    .orderBy(desc(trainingTalks.heldOn));

  const key = (r: { userId: string; topicId: string }) => `${r.userId}/${r.topicId}`;
  const recordsOf = groupBy(records, key);
  const talksOf = groupBy(talks, key);
  const usedTalks = new Set(records.map((r) => r.talkId));

  return assignments.map((a): TrainingRow => {
    const own = recordsOf.get(key(a)) ?? [];
    const open = own.find((r) => !r.signedAt) ?? null;
    const signed = own.find((r) => r.signedAt);
    const lastSignedAt = signed?.signedAt ?? null;
    const talk =
      talksOf.get(key(a))?.find((t) => !usedTalks.has(t.id) && talkCounts(t.heldOn, lastSignedAt, day)) ??
      null;
    const due = {
      dueOn: a.dueOn,
      dueSetAt: a.dueSetAt,
      intervalMonths: a.ownInterval ?? a.topicInterval,
      lastSignedAt,
    };
    const state = trainingState({ ...due, open, talkHeld: talk !== null }, day);
    const dueOn = nextDue(due);
    return {
      assignmentId: a.id,
      userId: a.userId,
      displayName: a.displayName,
      active: a.status === "active",
      topicId: a.topicId,
      title: a.title,
      hazardous: a.hazardous,
      intervalMonths: due.intervalMonths,
      state,
      dueOn,
      overdue: state !== "done" && dueOn < day,
      openRecordId: open?.id ?? null,
      talk: talk && {
        id: talk.id,
        heldOn: talk.heldOn,
        instructorName: talk.instructorName,
        instructorUserId: talk.instructorUserId,
      },
      last:
        signed && lastSignedAt
          ? {
              id: signed.id,
              signedAt: lastSignedAt,
              paperMissing: signed.paperRequired && signed.paperFiledOn === null,
            }
          : null,
    };
  });
}

/** Zuletzt veröffentlichter Inhalt eines Themas. */
export async function publishedVersion(tx: TenantTx, topicId: string) {
  const [row] = await tx
    .select()
    .from(trainingVersions)
    .where(and(eq(trainingVersions.topicId, topicId), isNotNull(trainingVersions.publishedAt)))
    .orderBy(desc(trainingVersions.publishedAt))
    .limit(1);
  return row ?? null;
}
