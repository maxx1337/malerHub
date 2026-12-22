import type { ReportKind } from "@malerhub/db";
import { type OutboxDb, type OutboxEntry, outboxDb } from "@/lib/outbox/outbox";
import { REPORT_UPLOAD_URL } from "@/lib/outbox/protocol";
import { type SyncState, syncStateOf } from "@/lib/outbox/sync-state";
import { REPORT_KINDS } from "./domain";

/** Eine Meldung, die noch auf dem Handy liegt (nur Text und Baustelle, nie das Foto). */
export interface PendingReport {
  id: string;
  kind: ReportKind;
  text: string;
  siteId: string | null;
  hasPhoto: boolean;
  createdAt: number;
  state: SyncState;
}

const isKind = (value: string | undefined): value is ReportKind =>
  REPORT_KINDS.some((kind) => kind === value);

/** Outbox-Eintrag einer Meldung in eine Anzeigezeile umsetzen; `null`, wenn es keine Meldung ist. */
export function toPendingReport(entry: OutboxEntry, ownerId: string): PendingReport | null {
  if (entry.url !== REPORT_UPLOAD_URL || entry.ownerId !== ownerId) return null;
  const { kind, text, siteId } = entry.fields;
  if (!isKind(kind) || !text) return null;
  return {
    id: entry.id,
    kind,
    text,
    siteId: siteId || null,
    hasPhoto: entry.file !== undefined,
    createdAt: entry.createdAt,
    state: syncStateOf(entry),
  };
}

/** Eigene Meldungen auf diesem Handy, neueste zuerst. Das Foto wird dabei nicht in die Liste übernommen. */
export async function readPendingReports(
  ownerId: string,
  db: OutboxDb = outboxDb(),
): Promise<PendingReport[]> {
  const entries = await db.entries
    .filter((e) => e.url === REPORT_UPLOAD_URL && e.ownerId === ownerId)
    .toArray();
  return entries
    .map((e) => toPendingReport(e, ownerId))
    .filter((r): r is PendingReport => r !== null)
    .sort((a, b) => b.createdAt - a.createdAt);
}
