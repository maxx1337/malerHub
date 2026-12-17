import { authorize } from "@malerhub/auth";
import { type AppDatabase, announcements, inboxReads, type TenantContext, writeAudit } from "@malerhub/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { markAnnouncementsSeen } from "./badge";
import {
  ANNOUNCEMENTS_INBOX,
  type AnnouncementInput,
  announcementInput,
  berlinDay,
  isCurrent,
} from "./domain";

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  expiresOn: string | null;
  createdAt: Date;
  /** Nach dem letzten Ansehen der Liste durch diese Person erschienen. */
  isNew: boolean;
}

/** Gültige Aushänge: angeheftete zuerst, dann die neuesten. Abgelaufene sieht niemand mehr. */
export async function listAnnouncements(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<AnnouncementItem[]> {
  return db.withTenant(ctx, async (tx) => {
    const [seen] = await tx
      .select({ seenAt: inboxReads.seenAt })
      .from(inboxReads)
      .where(and(eq(inboxReads.userId, ctx.userId), eq(inboxReads.inbox, ANNOUNCEMENTS_INBOX)));
    const rows = await tx
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        pinned: announcements.pinned,
        expiresOn: announcements.expiresOn,
        createdAt: announcements.createdAt,
      })
      .from(announcements)
      .orderBy(desc(announcements.pinned), desc(announcements.createdAt));
    const day = berlinDay(now);
    return rows
      .filter((r) => isCurrent(r.expiresOn, day))
      .map((r) => ({ ...r, isNew: !seen || r.createdAt > seen.seenAt }));
  });
}

export async function getAnnouncement(db: AppDatabase, ctx: TenantContext, id: string) {
  authorize(ctx, "announcements.manage");
  const [row] = await db.withTenant(ctx, (tx) =>
    tx
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        pinned: announcements.pinned,
        expiresOn: announcements.expiresOn,
      })
      .from(announcements)
      .where(eq(announcements.id, id)),
  );
  return row ?? null;
}

const PAST = "Das Ablaufdatum liegt in der Vergangenheit.";

function validate(input: unknown, now: Date): Result<AnnouncementInput> {
  const parsed = announcementInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Eingabe prüfen." };
  if (parsed.data.expiresOn && parsed.data.expiresOn < berlinDay(now)) return { ok: false, message: PAST };
  return { ok: true, data: parsed.data };
}

/** Admin/Büro: neuer Aushang. Für die schreibende Person gilt er als gesehen (kein Push an sich selbst). */
export async function createAnnouncement(
  db: AppDatabase,
  ctx: TenantContext,
  input: unknown,
  now = new Date(),
): Promise<Result<{ id: string }>> {
  authorize(ctx, "announcements.manage");
  const valid = validate(input, now);
  if (!valid.ok) return valid;
  return db.withTenant(ctx, async (tx) => {
    const [row] = await tx
      .insert(announcements)
      .values({ tenantId: ctx.tenantId, ...valid.data })
      .returning({ id: announcements.id });
    if (!row) throw new Error("Aushang nicht gespeichert");
    await markAnnouncementsSeen(tx, ctx, sql`now()`);
    await writeAudit(tx, { action: "create", entityType: "announcement", entityId: row.id });
    return { ok: true, data: { id: row.id } };
  });
}

const GONE: Result = { ok: false, message: "Diesen Aushang gibt es nicht mehr." };

export async function updateAnnouncement(
  db: AppDatabase,
  ctx: TenantContext,
  id: string,
  input: unknown,
  now = new Date(),
): Promise<Result> {
  authorize(ctx, "announcements.manage");
  const valid = validate(input, now);
  if (!valid.ok) return valid;
  return db.withTenant(ctx, async (tx) => {
    const changed = await tx
      .update(announcements)
      .set({ ...valid.data, updatedAt: sql`now()` })
      .where(eq(announcements.id, id))
      .returning({ id: announcements.id });
    if (changed.length === 0) return GONE;
    await writeAudit(tx, { action: "update", entityType: "announcement", entityId: id });
    return { ok: true, data: undefined };
  });
}

export async function deleteAnnouncement(db: AppDatabase, ctx: TenantContext, id: string): Promise<Result> {
  authorize(ctx, "announcements.manage");
  return db.withTenant(ctx, async (tx) => {
    const deleted = await tx
      .delete(announcements)
      .where(eq(announcements.id, id))
      .returning({ id: announcements.id });
    if (deleted.length === 0) return GONE;
    await writeAudit(tx, { action: "delete", entityType: "announcement", entityId: id });
    return { ok: true, data: undefined };
  });
}
