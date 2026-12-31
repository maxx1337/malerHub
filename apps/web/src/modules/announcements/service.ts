import { randomUUID } from "node:crypto";
import { authorize } from "@malerhub/auth";
import {
  type AppDatabase,
  announcementRequests,
  announcements,
  type TenantContext,
  type TenantTx,
  writeAudit,
} from "@malerhub/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { withModule } from "@/server/module-guard";
import { announcedAt, markAnnouncementsSeen, seenAtOf } from "./badge";
import {
  type AnnouncementInput,
  announcementInput,
  berlinDay,
  isCurrent,
  MODULE_ID,
  type PhotoVariant,
  photoAltInput,
} from "./domain";
import { queueFileDeletion } from "./files";

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  expiresOn: string | null;
  createdAt: Date;
  photo: { id: string; alt: string } | null;
  /** Zählt jede Änderung. */
  revision: number;
  /** Nach dem letzten Ansehen der Liste durch diese Person erschienen. */
  isNew: boolean;
}

const toPhoto = (id: string | null, alt: string | null) => (id && alt ? { id, alt } : null);

/** Gültige Aushänge: angeheftete zuerst, dann die neuesten. Abgelaufene sieht niemand mehr. */
export async function listAnnouncements(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<AnnouncementItem[]> {
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const rows = await tx
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        pinned: announcements.pinned,
        expiresOn: announcements.expiresOn,
        createdAt: announcements.createdAt,
        photoId: announcements.photoId,
        photoAlt: announcements.photoAlt,
        revision: announcements.revision,
        isNew: sql<boolean>`${announcedAt} > ${seenAtOf(ctx.userId)}`,
      })
      .from(announcements)
      .orderBy(desc(announcements.pinned), desc(announcements.createdAt));
    const day = berlinDay(now);
    return rows
      .filter((r) => isCurrent(r.expiresOn, day))
      .map(({ photoId, photoAlt, ...r }) => ({
        ...r,
        photo: toPhoto(photoId, photoAlt),
        isNew: Boolean(r.isNew),
      }));
  });
}

export async function getAnnouncement(db: AppDatabase, ctx: TenantContext, id: string) {
  authorize(ctx, "announcements.manage");
  const [row] = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        pinned: announcements.pinned,
        expiresOn: announcements.expiresOn,
        revision: announcements.revision,
        photoId: announcements.photoId,
        photoAlt: announcements.photoAlt,
      })
      .from(announcements)
      .where(eq(announcements.id, id)),
  );
  if (!row) return null;
  const { photoId, photoAlt, ...rest } = row;
  return { ...rest, photo: toPhoto(photoId, photoAlt) };
}

/**
 * Speicherschlüssel eines Bildes für jede Person im Betrieb, solange der Aushang gilt. Gesucht wird
 * über die ID der Bildversion: Nach Ersetzen, Entfernen oder Löschen gibt es sie nicht mehr.
 */
export async function announcementPhotoKey(
  db: AppDatabase,
  ctx: TenantContext,
  photoId: string,
  variant: PhotoVariant,
  now = new Date(),
): Promise<string | null> {
  const [row] = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx
      .select({
        photo: announcements.photoKey,
        thumb: announcements.thumbKey,
        expiresOn: announcements.expiresOn,
      })
      .from(announcements)
      .where(eq(announcements.photoId, photoId)),
  );
  return row && isCurrent(row.expiresOn, berlinDay(now)) ? row[variant] : null;
}

/** Gespeicherte Bilddateien, noch ohne Aushang (`photos.ts`). */
export interface StoredPhoto {
  key: string;
  thumbKey: string;
  byteSize: number;
}

/** Upload aus der Outbox: Bild und Idempotency-Key. */
export interface PhotoUpload {
  idempotencyKey: string;
  photo: StoredPhoto;
}

export type PhotoChange = { action: "keep" } | { action: "remove" } | ({ action: "replace" } & PhotoUpload);

type Failure = { ok: false; reason: "invalid" | "gone" | "conflict"; message: string };
export type SaveResult<T> = { ok: true; data: T } | Failure;

const invalid = (message = "Eingabe prüfen."): Failure => ({ ok: false, reason: "invalid", message });
const GONE: Failure = { ok: false, reason: "gone", message: "Diesen Aushang gibt es nicht mehr." };
const CONFLICT: Failure = {
  ok: false,
  reason: "conflict",
  message: "Der Aushang wurde inzwischen geändert. Bitte die Seite neu laden und noch einmal bearbeiten.",
};

function validate(input: unknown, now: Date): SaveResult<AnnouncementInput> {
  const parsed = announcementInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
  if (parsed.data.expiresOn && parsed.data.expiresOn < berlinDay(now))
    return invalid("Das Ablaufdatum liegt in der Vergangenheit.");
  return { ok: true, data: parsed.data };
}

function validateAlt(input: unknown): SaveResult<string> {
  const alt = typeof input === "object" && input && "photoAlt" in input ? input.photoAlt : "";
  const parsed = photoAltInput.safeParse(alt);
  return parsed.success ? { ok: true, data: parsed.data } : invalid(parsed.error.issues[0]?.message);
}

const photoColumns = (photo: StoredPhoto, alt: string) => ({
  photoId: randomUUID(),
  photoKey: photo.key,
  photoByteSize: photo.byteSize,
  photoAlt: alt,
  thumbKey: photo.thumbKey,
});

async function insertAnnouncement(
  tx: TenantTx,
  ctx: TenantContext,
  values: Omit<typeof announcements.$inferInsert, "tenantId">,
): Promise<string> {
  const [row] = await tx
    .insert(announcements)
    .values({ ...values, tenantId: ctx.tenantId })
    .returning({ id: announcements.id });
  if (!row) throw new Error("Aushang nicht gespeichert");
  await markAnnouncementsSeen(tx, ctx, sql`now()`);
  await writeAudit(tx, { action: "create", entityType: "announcement", entityId: row.id });
  return row.id;
}

/** Admin/Büro: neuer Aushang. Für die schreibende Person gilt er als gesehen (kein Push an sich selbst). */
export async function createAnnouncement(
  db: AppDatabase,
  ctx: TenantContext,
  input: unknown,
  now = new Date(),
): Promise<SaveResult<{ id: string }>> {
  authorize(ctx, "announcements.manage");
  const valid = validate(input, now);
  if (!valid.ok) return valid;
  return withModule(db, ctx, MODULE_ID, async (tx) => ({
    ok: true,
    data: { id: await insertAnnouncement(tx, ctx, valid.data) },
  }));
}

const requestKnown = (tx: TenantTx, key: string) =>
  tx
    .select({ key: announcementRequests.idempotencyKey })
    .from(announcementRequests)
    .where(eq(announcementRequests.idempotencyKey, key))
    .then((rows) => rows.length > 0);

/** Wurde dieser Upload schon verarbeitet? (vor Prüfung, Kontingent und Speichern des Bildes) */
export async function isProcessed(
  db: AppDatabase,
  ctx: TenantContext,
  idempotencyKey: string,
): Promise<boolean> {
  authorize(ctx, "announcements.manage");
  return withModule(db, ctx, MODULE_ID, (tx) => requestKnown(tx, idempotencyKey));
}

/** Neuer Aushang mit Bild, höchstens einmal je Idempotency-Key. `stored: false`: war schon verarbeitet. */
export async function createAnnouncementWithPhoto(
  db: AppDatabase,
  ctx: TenantContext,
  input: unknown,
  { idempotencyKey, photo }: PhotoUpload,
  now = new Date(),
): Promise<SaveResult<{ stored: boolean }>> {
  authorize(ctx, "announcements.manage");
  const valid = validate(input, now);
  if (!valid.ok) return valid;
  const alt = validateAlt(input);
  if (!alt.ok) return alt;
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    // Eine parallele Wiederholung wartet hier, bis die erste fertig ist.
    const fresh = await tx
      .insert(announcementRequests)
      .values({ tenantId: ctx.tenantId, idempotencyKey })
      .onConflictDoNothing()
      .returning({ key: announcementRequests.idempotencyKey });
    if (fresh.length === 0) return { ok: true, data: { stored: false } };
    await insertAnnouncement(tx, ctx, { ...valid.data, ...photoColumns(photo, alt.data) });
    return { ok: true, data: { stored: true } };
  });
}

const fileColumns = { photoKey: announcements.photoKey, thumbKey: announcements.thumbKey };

/**
 * Aushang ändern. `revision` ist der geladene Stand; hat inzwischen jemand gespeichert, wird nichts
 * überschrieben. `reannounce`: gilt wieder für alle als neu, der Job benachrichtigt erneut (ohne die ändernde
 * Person). `removedFiles`: nicht mehr verwendete Dateien, die der Aufrufer gleich löschen kann.
 */
export async function updateAnnouncement(
  db: AppDatabase,
  ctx: TenantContext,
  id: string,
  input: unknown,
  { revision, photo, reannounce = false }: { revision: number; photo: PhotoChange; reannounce?: boolean },
  now = new Date(),
): Promise<SaveResult<{ stored: boolean; removedFiles: string[] }>> {
  authorize(ctx, "announcements.manage");
  const valid = validate(input, now);
  if (!valid.ok) return valid;
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    // Sperre auf der Zeile: gleichzeitige Änderungen und Wiederholungen laufen nacheinander.
    const [current] = await tx
      .select({ ...fileColumns, revision: announcements.revision })
      .from(announcements)
      .where(eq(announcements.id, id))
      .for("update");
    if (photo.action === "replace" && (await requestKnown(tx, photo.idempotencyKey)))
      return { ok: true, data: { stored: false, removedFiles: [] } };
    if (!current) return GONE;
    if (current.revision !== revision) return CONFLICT;

    let columns: Partial<typeof announcements.$inferInsert> = {};
    if (photo.action === "remove") {
      columns = { photoId: null, photoKey: null, photoByteSize: null, photoAlt: null, thumbKey: null };
    } else if (photo.action === "replace" || current.photoKey) {
      const alt = validateAlt(input);
      if (!alt.ok) return alt;
      columns = photo.action === "replace" ? photoColumns(photo.photo, alt.data) : { photoAlt: alt.data };
    }
    if (photo.action === "replace")
      await tx
        .insert(announcementRequests)
        .values({ tenantId: ctx.tenantId, idempotencyKey: photo.idempotencyKey });
    await tx
      .update(announcements)
      .set({
        ...valid.data,
        ...columns,
        ...(reannounce && { reannouncedAt: sql`now()` }),
        revision: revision + 1,
        updatedAt: sql`now()`,
      })
      .where(and(eq(announcements.id, id), eq(announcements.revision, revision)));
    if (reannounce) await markAnnouncementsSeen(tx, ctx, sql`now()`);
    const removedFiles = photo.action === "keep" ? [] : await queueFileDeletion(tx, ctx.tenantId, [current]);
    await writeAudit(tx, { action: "update", entityType: "announcement", entityId: id });
    return { ok: true, data: { stored: true, removedFiles } };
  });
}

export async function deleteAnnouncement(
  db: AppDatabase,
  ctx: TenantContext,
  id: string,
): Promise<SaveResult<{ removedFiles: string[] }>> {
  authorize(ctx, "announcements.manage");
  return withModule(db, ctx, MODULE_ID, async (tx) => {
    const deleted = await tx.delete(announcements).where(eq(announcements.id, id)).returning(fileColumns);
    if (deleted.length === 0) return GONE;
    const removedFiles = await queueFileDeletion(tx, ctx.tenantId, deleted);
    await writeAudit(tx, { action: "delete", entityType: "announcement", entityId: id });
    return { ok: true, data: { removedFiles } };
  });
}

/** Gehört die Datei zu einem Aushang? (nach einem Fehler mit unklarem Ergebnis) */
export async function isPhotoReferenced(db: AppDatabase, ctx: TenantContext, key: string): Promise<boolean> {
  authorize(ctx, "announcements.manage");
  const rows = await withModule(db, ctx, MODULE_ID, (tx) =>
    tx.select({ id: announcements.id }).from(announcements).where(eq(announcements.photoKey, key)),
  );
  return rows.length > 0;
}
