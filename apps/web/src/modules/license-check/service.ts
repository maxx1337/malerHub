import { authorize } from "@malerhub/auth";
import {
  type AppDatabase,
  licenseCheckPhotos,
  licenseCheckSettings,
  licenseChecks,
  licenseDrivers,
  type TenantContext,
  type TenantTx,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type * as z from "zod";
import type { FileStorage } from "@/server/storage/types";
import {
  type approveInput,
  type CheckState,
  checkState,
  DEFAULT_SETTINGS,
  type driverInput,
  expiresSoon,
  isSubmitted,
  type LicenseSettings,
  missingClasses,
  needsNewCheck,
  type rejectInput,
  type settingsInput,
  today,
} from "./domain";

/**
 * Anwendungsfälle der Führerscheinkontrolle. Erste Schicht: `authorize` (Rolle) und Besitzprüfung;
 * zweite Schicht: RLS über `db.withTenant`. Gibt Speicherschlüssel verworfener Fotos zurück, die
 * der Aufrufer nach dem Commit mit `purgeDiscardedPhotos` löscht.
 */

type Side = "front" | "back";

export interface ApprovedFacts {
  checkedOn: string;
  reviewerName: string;
  licenseClasses: string[];
  licenseExpiresOn: string | null;
}

export async function loadSettings(tx: TenantTx): Promise<LicenseSettings> {
  const [row] = await tx.select().from(licenseCheckSettings);
  return row ?? DEFAULT_SETTINGS;
}

/** Nicht verworfene Fotoseiten je Kontrolle. */
async function sidesByCheck(tx: TenantTx, checkIds: string[]): Promise<Map<string, Set<Side>>> {
  const map = new Map<string, Set<Side>>();
  if (checkIds.length === 0) return map;
  const rows = await tx
    .select({ checkId: licenseCheckPhotos.checkId, side: licenseCheckPhotos.side })
    .from(licenseCheckPhotos)
    .where(and(inArray(licenseCheckPhotos.checkId, checkIds), isNull(licenseCheckPhotos.discardedAt)));
  for (const r of rows) {
    const set = map.get(r.checkId) ?? new Set<Side>();
    set.add(r.side);
    map.set(r.checkId, set);
  }
  return map;
}

/** Letzte geprüfte Kontrolle je Person (sichtbar nach RLS). */
async function latestApprovedByUser(tx: TenantTx, userIds?: string[]): Promise<Map<string, ApprovedFacts>> {
  const rows = await tx
    .selectDistinctOn([licenseChecks.userId], {
      userId: licenseChecks.userId,
      checkedOn: licenseChecks.checkedOn,
      reviewerName: licenseChecks.reviewerName,
      licenseClasses: licenseChecks.licenseClasses,
      licenseExpiresOn: licenseChecks.licenseExpiresOn,
    })
    .from(licenseChecks)
    .where(
      and(eq(licenseChecks.status, "approved"), userIds ? inArray(licenseChecks.userId, userIds) : undefined),
    )
    .orderBy(licenseChecks.userId, desc(licenseChecks.checkedOn), desc(licenseChecks.updatedAt));
  return new Map(
    rows.map((r) => [
      r.userId,
      {
        checkedOn: r.checkedOn ?? "",
        reviewerName: r.reviewerName ?? "",
        licenseClasses: r.licenseClasses ?? [],
        licenseExpiresOn: r.licenseExpiresOn,
      },
    ]),
  );
}

/** Neue offene Kontrolle anlegen, falls fällig (idempotent über den eindeutigen Index). */
async function ensureOpenCheck(
  tx: TenantTx,
  tenantId: string,
  userId: string,
  settings: LicenseSettings,
  day: string,
): Promise<void> {
  const latest = (await latestApprovedByUser(tx, [userId])).get(userId);
  if (!needsNewCheck(latest, settings.intervalMonths, day)) return;
  await tx.insert(licenseChecks).values({ tenantId, userId }).onConflictDoNothing();
}

// --- Übersicht (Büro, Geschäftsführung) ---

export interface OverviewRow {
  userId: string;
  displayName: string;
  active: boolean;
  requiredClasses: string[];
  state: CheckState | "none";
  openCheckId: string | null;
  openSince: Date | null;
  latestApproved: ApprovedFacts | null;
  expiresSoon: boolean;
  missingClasses: string[];
}

export async function overview(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<{ rows: OverviewRow[]; settings: LicenseSettings }> {
  authorize(ctx, "license.view");
  return db.withTenant(ctx, async (tx) => {
    const settings = await loadSettings(tx);
    const drivers = await tx
      .select({
        userId: licenseDrivers.userId,
        requiredClasses: licenseDrivers.requiredClasses,
        displayName: users.displayName,
        status: users.status,
      })
      .from(licenseDrivers)
      .innerJoin(users, eq(users.id, licenseDrivers.userId))
      .orderBy(asc(users.displayName));
    const open = await tx
      .select({
        id: licenseChecks.id,
        userId: licenseChecks.userId,
        createdAt: licenseChecks.createdAt,
        rejectedAt: licenseChecks.rejectedAt,
        rejectionReason: licenseChecks.rejectionReason,
      })
      .from(licenseChecks)
      .where(eq(licenseChecks.status, "open"));
    const sides = await sidesByCheck(
      tx,
      open.map((c) => c.id),
    );
    const approved = await latestApprovedByUser(tx);
    const openByUser = new Map(open.map((c) => [c.userId, c]));
    const day = today(now);

    const rows = drivers.map((d): OverviewRow => {
      const check = openByUser.get(d.userId);
      const latest = approved.get(d.userId) ?? null;
      const state: OverviewRow["state"] = check
        ? checkState(
            {
              status: "open",
              createdAt: check.createdAt,
              rejectedAt: check.rejectedAt,
              rejectionReason: check.rejectionReason,
              sides: sides.get(check.id) ?? new Set(),
            },
            settings,
            now,
          )
        : latest
          ? "approved"
          : "none";
      return {
        userId: d.userId,
        displayName: d.displayName,
        active: d.status === "active",
        requiredClasses: d.requiredClasses,
        state,
        openCheckId: check?.id ?? null,
        openSince: check?.createdAt ?? null,
        latestApproved: latest,
        expiresSoon: latest ? expiresSoon(latest.licenseExpiresOn, settings.expiryWarningDays, day) : false,
        missingClasses: latest ? missingClasses(d.requiredClasses, latest.licenseClasses) : [],
      };
    });
    return { rows, settings };
  });
}

/** Daten für den PDF-Nachweis (protokolliert als Export). */
export async function exportOverview(db: AppDatabase, ctx: TenantContext, now = new Date()) {
  const result = await overview(db, ctx, now);
  await db.withTenant(ctx, (tx) =>
    writeAudit(tx, {
      action: "export",
      entityType: "license_check_report",
      details: { drivers: result.rows.length },
    }),
  );
  return result;
}

// --- Eigene Kontrolle (jede Person, die fahren darf) ---

export interface MyCheck {
  requiredClasses: string[];
  check: {
    id: string;
    state: CheckState;
    rejectionReason: string | null;
    sides: Side[];
  } | null;
  latestApproved: ApprovedFacts | null;
  expiresSoon: boolean;
}

/** `null`, wenn die Person nicht als Fahrer eingetragen ist. Liest nur eigene Zeilen. */
export async function myCheck(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<MyCheck | null> {
  return db.withTenant(ctx, async (tx) => {
    const [driver] = await tx
      .select({ requiredClasses: licenseDrivers.requiredClasses })
      .from(licenseDrivers)
      .where(eq(licenseDrivers.userId, ctx.userId));
    if (!driver) return null;
    const [open] = await tx
      .select()
      .from(licenseChecks)
      .where(and(eq(licenseChecks.userId, ctx.userId), eq(licenseChecks.status, "open")));
    const latest = (await latestApprovedByUser(tx, [ctx.userId])).get(ctx.userId) ?? null;
    // Die Fristen stehen nur für Büro lesbar in den Einstellungen; für die eigene Ansicht reichen Standardwerte.
    const settings = DEFAULT_SETTINGS;
    let check: MyCheck["check"] = null;
    if (open) {
      const sides = (await sidesByCheck(tx, [open.id])).get(open.id) ?? new Set<Side>();
      check = {
        id: open.id,
        state: checkState(
          {
            status: "open",
            createdAt: open.createdAt,
            rejectedAt: open.rejectedAt,
            rejectionReason: open.rejectionReason,
            sides,
          },
          settings,
          now,
        ),
        rejectionReason: open.rejectionReason,
        sides: [...sides],
      };
    }
    return {
      requiredClasses: driver.requiredClasses,
      check,
      latestApproved: latest,
      expiresSoon: latest
        ? expiresSoon(latest.licenseExpiresOn, settings.expiryWarningDays, today(now))
        : false,
    };
  });
}

// --- Fahrer und Einstellungen (Admin/Büro) ---

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

/** Aktive Person im eigenen Betrieb (RLS) – sonst `undefined`. */
async function activeUser(tx: TenantTx, userId: string) {
  const [row] = await tx
    .select({ id: users.id, roleKey: users.roleKey, status: users.status })
    .from(users)
    .where(eq(users.id, userId));
  return row?.status === "active" ? row : undefined;
}

/** Fahrer eintragen oder Klassen ändern. Legt sofort eine offene Kontrolle an, falls fällig. */
export async function saveDriver(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof driverInput>,
  now = new Date(),
): Promise<Result> {
  authorize(ctx, "license.manage");
  return db.withTenant(ctx, async (tx) => {
    if (!(await activeUser(tx, input.userId))) return { ok: false, message: "Person nicht gefunden." };
    const [row] = await tx
      .insert(licenseDrivers)
      .values({ tenantId: ctx.tenantId, userId: input.userId, requiredClasses: input.requiredClasses })
      .onConflictDoUpdate({
        target: licenseDrivers.userId,
        set: { requiredClasses: input.requiredClasses },
      })
      .returning({ id: licenseDrivers.id });
    await ensureOpenCheck(tx, ctx.tenantId, input.userId, await loadSettings(tx), today(now));
    await writeAudit(tx, {
      action: "update",
      entityType: "license_driver",
      entityId: row?.id,
      details: { userId: input.userId, fields: ["required_classes"] },
    });
    return { ok: true, data: undefined };
  });
}

/** Person darf nicht mehr fahren: offene Kontrolle samt Fotos weg, Nachweise geprüfter Kontrollen bleiben. */
export async function removeDriver(
  db: AppDatabase,
  ctx: TenantContext,
  userId: string,
): Promise<Result<{ discardedKeys: string[] }>> {
  authorize(ctx, "license.manage");
  return db.withTenant(ctx, async (tx) => {
    const [driver] = await tx
      .select({ id: licenseDrivers.id })
      .from(licenseDrivers)
      .where(eq(licenseDrivers.userId, userId));
    if (!driver) return { ok: false, message: "Nicht als Fahrer eingetragen." };
    const openIds = (
      await tx
        .select({ id: licenseChecks.id })
        .from(licenseChecks)
        .where(and(eq(licenseChecks.userId, userId), eq(licenseChecks.status, "open")))
    ).map((r) => r.id);
    const discardedKeys = await discardPhotos(tx, openIds);
    await tx.delete(licenseDrivers).where(eq(licenseDrivers.id, driver.id));
    // Offene Kontrolle weg (Foto-Zeilen per Cascade). Dateien löscht die Action; schlägt das fehl,
    // entfernt der Job sie als verwaiste Dateien.
    if (openIds.length > 0) await tx.delete(licenseChecks).where(inArray(licenseChecks.id, openIds));
    await writeAudit(tx, {
      action: "delete",
      entityType: "license_driver",
      entityId: driver.id,
      details: { userId },
    });
    return { ok: true, data: { discardedKeys } };
  });
}

export async function saveSettings(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof settingsInput>,
): Promise<Result> {
  authorize(ctx, "license.manage");
  return db.withTenant(ctx, async (tx) => {
    if (input.responsibleUserId) {
      const person = await activeUser(tx, input.responsibleUserId);
      if (!person || !["admin", "office"].includes(person.roleKey)) {
        return { ok: false, message: "Zuständig kann nur eine Person aus Büro oder Verwaltung sein." };
      }
    }
    await tx
      .insert(licenseCheckSettings)
      .values({ tenantId: ctx.tenantId, ...input })
      .onConflictDoUpdate({
        target: licenseCheckSettings.tenantId,
        set: { ...input, updatedAt: sql`now()` },
      });
    await writeAudit(tx, {
      action: "update",
      entityType: "license_check_settings",
      details: { fields: Object.keys(input) },
    });
    return { ok: true, data: undefined };
  });
}

// --- Fotos hochladen (die Person selbst) ---

export type UploadTarget = "ok" | "duplicate" | "closed";

/** Vor dem Speichern der Datei: schon angekommen (Wiederholung) oder Kontrolle nicht mehr offen? */
export async function photoUploadTarget(
  db: AppDatabase,
  ctx: TenantContext,
  checkId: string,
  idempotencyKey: string,
): Promise<UploadTarget> {
  return db.withTenant(ctx, async (tx) => {
    const [dup] = await tx
      .select({ id: licenseCheckPhotos.id })
      .from(licenseCheckPhotos)
      .where(eq(licenseCheckPhotos.idempotencyKey, idempotencyKey));
    if (dup) return "duplicate";
    const [check] = await tx
      .select({ id: licenseChecks.id })
      .from(licenseChecks)
      .where(
        and(
          eq(licenseChecks.id, checkId),
          eq(licenseChecks.userId, ctx.userId),
          eq(licenseChecks.status, "open"),
        ),
      );
    return check ? "ok" : "closed";
  });
}

/**
 * Sperrt eine Kontrolle für Foto-Änderungen bis zum Ende der Transaktion (Upload ↔ Prüfung).
 * Advisory Lock statt FOR UPDATE, weil der Fahrer keine UPDATE-Rechte auf die Kontrolle hat.
 */
async function lockCheckPhotos(tx: TenantTx, checkId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${checkId}, 0))`);
}

/** Foto speichern; ein älteres Foto derselben Seite wird verworfen (neu aufgenommen). */
export async function recordPhoto(
  db: AppDatabase,
  ctx: TenantContext,
  input: { checkId: string; side: Side; idempotencyKey: string; storageKey: string; byteSize: number },
): Promise<{ target: UploadTarget; discardedKeys: string[] }> {
  return db.withTenant(ctx, async (tx) => {
    // Sperre zuerst: gleichzeitige Uploads und eine laufende Prüfung warten aufeinander.
    await lockCheckPhotos(tx, input.checkId);
    const [check] = await tx
      .select({ id: licenseChecks.id })
      .from(licenseChecks)
      .where(
        and(
          eq(licenseChecks.id, input.checkId),
          eq(licenseChecks.userId, ctx.userId),
          eq(licenseChecks.status, "open"),
        ),
      );
    if (!check) return { target: "closed", discardedKeys: [] };
    const [seen] = await tx
      .select({ id: licenseCheckPhotos.id })
      .from(licenseCheckPhotos)
      .where(eq(licenseCheckPhotos.idempotencyKey, input.idempotencyKey));
    if (seen) return { target: "duplicate", discardedKeys: [] };
    const previous = await tx
      .update(licenseCheckPhotos)
      .set({ discardedAt: sql`now()` })
      .where(
        and(
          eq(licenseCheckPhotos.checkId, input.checkId),
          eq(licenseCheckPhotos.side, input.side),
          eq(licenseCheckPhotos.userId, ctx.userId),
          isNull(licenseCheckPhotos.discardedAt),
        ),
      )
      .returning({ key: licenseCheckPhotos.storageKey });
    // Ohne ON CONFLICT: ein Konflikt bricht die Transaktion ab, das Verwerfen oben gilt dann nicht.
    await tx.insert(licenseCheckPhotos).values({ tenantId: ctx.tenantId, userId: ctx.userId, ...input });
    return { target: "ok", discardedKeys: previous.map((p) => p.key) };
  });
}

// --- Prüfen (Admin/Büro, nie die eigene Kontrolle) ---

export interface ReviewData {
  checkId: string;
  userId: string;
  displayName: string;
  requiredClasses: string[];
  rejectionReason: string | null;
  photos: { id: string; side: Side }[];
  latestApproved: ApprovedFacts | null;
}

/** Fotos ansehen = sensibler Zugriff: wird protokolliert (nur IDs). */
export async function reviewData(
  db: AppDatabase,
  ctx: TenantContext,
  checkId: string,
): Promise<ReviewData | null> {
  authorize(ctx, "license.review");
  return db.withTenant(ctx, async (tx) => {
    const [row] = await tx
      .select({
        checkId: licenseChecks.id,
        userId: licenseChecks.userId,
        rejectionReason: licenseChecks.rejectionReason,
        displayName: users.displayName,
      })
      .from(licenseChecks)
      .innerJoin(users, eq(users.id, licenseChecks.userId))
      .where(
        and(
          eq(licenseChecks.id, checkId),
          eq(licenseChecks.status, "open"),
          ne(licenseChecks.userId, ctx.userId),
        ),
      );
    if (!row) return null;
    const [driver] = await tx
      .select({ requiredClasses: licenseDrivers.requiredClasses })
      .from(licenseDrivers)
      .where(eq(licenseDrivers.userId, row.userId));
    const photos = await tx
      .select({ id: licenseCheckPhotos.id, side: licenseCheckPhotos.side })
      .from(licenseCheckPhotos)
      .where(and(eq(licenseCheckPhotos.checkId, checkId), isNull(licenseCheckPhotos.discardedAt)))
      .orderBy(asc(licenseCheckPhotos.side));
    if (photos.length > 0) {
      await writeAudit(tx, {
        action: "view",
        entityType: "license_check_photos",
        entityId: checkId,
        details: { photos: photos.map((p) => p.id) },
      });
    }
    const latest = (await latestApprovedByUser(tx, [row.userId])).get(row.userId) ?? null;
    return { ...row, requiredClasses: driver?.requiredClasses ?? [], photos, latestApproved: latest };
  });
}

/** Speicherschlüssel eines Fotos zum Ausliefern (nur Prüfende, nie eigene Kontrolle). */
export async function photoForReview(
  db: AppDatabase,
  ctx: TenantContext,
  photoId: string,
): Promise<string | null> {
  authorize(ctx, "license.review");
  return db.withTenant(ctx, async (tx) => {
    const [row] = await tx
      .select({ key: licenseCheckPhotos.storageKey })
      .from(licenseCheckPhotos)
      .where(
        and(
          eq(licenseCheckPhotos.id, photoId),
          isNull(licenseCheckPhotos.discardedAt),
          ne(licenseCheckPhotos.userId, ctx.userId),
        ),
      );
    return row?.key ?? null;
  });
}

async function discardPhotos(tx: TenantTx, checkIds: string[]): Promise<string[]> {
  if (checkIds.length === 0) return [];
  const rows = await tx
    .update(licenseCheckPhotos)
    .set({ discardedAt: sql`now()` })
    .where(and(inArray(licenseCheckPhotos.checkId, checkIds), isNull(licenseCheckPhotos.discardedAt)))
    .returning({ key: licenseCheckPhotos.storageKey });
  return rows.map((r) => r.key);
}

/** Offene, fremde Kontrolle sperren (für die Prüfung). */
async function lockReviewable(tx: TenantTx, ctx: TenantContext, checkId: string) {
  await lockCheckPhotos(tx, checkId);
  const [check] = await tx
    .select({ id: licenseChecks.id, userId: licenseChecks.userId })
    .from(licenseChecks)
    .where(
      and(
        eq(licenseChecks.id, checkId),
        eq(licenseChecks.status, "open"),
        ne(licenseChecks.userId, ctx.userId),
      ),
    )
    .for("update");
  return check;
}

/**
 * Bestätigen: Ergebnis speichern, Fotos verwerfen. Gespeichert bleiben nur Prüfdatum, Prüfer,
 * Klassen, Ablaufdatum und Ergebnis.
 */
export async function approveCheck(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof approveInput>,
): Promise<Result<{ discardedKeys: string[] }>> {
  authorize(ctx, "license.review");
  return db.withTenant(ctx, async (tx) => {
    const check = await lockReviewable(tx, ctx, input.checkId);
    if (!check) return { ok: false, message: "Diese Kontrolle kann nicht (mehr) geprüft werden." };
    const sides = (await sidesByCheck(tx, [check.id])).get(check.id) ?? new Set<Side>();
    if (!isSubmitted({ sides })) return { ok: false, message: "Es fehlen noch Fotos." };
    const [reviewer] = await tx
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, ctx.userId));
    await tx
      .update(licenseChecks)
      .set({
        status: "approved",
        checkedOn: input.checkedOn,
        licenseClasses: input.licenseClasses,
        licenseExpiresOn: input.licenseExpiresOn,
        reviewerUserId: ctx.userId,
        reviewerName: reviewer?.displayName ?? "",
        updatedAt: sql`now()`,
      })
      .where(eq(licenseChecks.id, check.id));
    const discardedKeys = await discardPhotos(tx, [check.id]);
    await writeAudit(tx, {
      action: "update",
      entityType: "license_check",
      entityId: check.id,
      details: { result: "approved", photosDiscarded: discardedKeys.length },
    });
    return { ok: true, data: { discardedKeys } };
  });
}

/** Ablehnen mit Grund: Fotos verwerfen, die Person fotografiert neu. */
export async function rejectCheck(
  db: AppDatabase,
  ctx: TenantContext,
  input: z.infer<typeof rejectInput>,
): Promise<Result<{ discardedKeys: string[] }>> {
  authorize(ctx, "license.review");
  return db.withTenant(ctx, async (tx) => {
    const check = await lockReviewable(tx, ctx, input.checkId);
    if (!check) return { ok: false, message: "Diese Kontrolle kann nicht (mehr) geprüft werden." };
    await tx
      .update(licenseChecks)
      .set({ rejectionReason: input.reason, rejectedAt: sql`now()`, updatedAt: sql`now()` })
      .where(eq(licenseChecks.id, check.id));
    const discardedKeys = await discardPhotos(tx, [check.id]);
    await writeAudit(tx, {
      action: "update",
      entityType: "license_check",
      entityId: check.id,
      details: { result: "rejected", photosDiscarded: discardedKeys.length },
    });
    return { ok: true, data: { discardedKeys } };
  });
}

/**
 * Verworfene Fotos endgültig löschen: erst die Datei, dann die Zeile. Schlägt das Löschen einer
 * Datei fehl, bleibt die Zeile stehen und der Job versucht es erneut. Gibt die Zahl gelöschter zurück.
 */
export async function purgeDiscardedPhotos(
  db: AppDatabase,
  ctx: TenantContext,
  storage: FileStorage,
  keys: string[],
): Promise<number> {
  const deleted: string[] = [];
  for (const key of keys) {
    try {
      await storage.delete(key);
      deleted.push(key);
    } catch {
      console.warn("Foto konnte nicht gelöscht werden; der Aufräum-Job versucht es erneut.");
    }
  }
  if (deleted.length === 0) return 0;
  await db.withTenant(ctx, async (tx) => {
    await tx
      .delete(licenseCheckPhotos)
      .where(and(inArray(licenseCheckPhotos.storageKey, deleted), isNotNull(licenseCheckPhotos.discardedAt)));
  });
  return deleted.length;
}

// --- Verwaltungsseite (Admin/Büro) ---

export async function managementData(db: AppDatabase, ctx: TenantContext) {
  authorize(ctx, "license.manage");
  return db.withTenant(ctx, async (tx) => {
    const people = await tx
      .select({ id: users.id, displayName: users.displayName, roleKey: users.roleKey })
      .from(users)
      .where(eq(users.status, "active"))
      .orderBy(asc(users.displayName));
    const drivers = await tx
      .select({ userId: licenseDrivers.userId, requiredClasses: licenseDrivers.requiredClasses })
      .from(licenseDrivers);
    return { people, drivers, settings: await loadSettings(tx) };
  });
}
