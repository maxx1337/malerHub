import { licenseCheckPhotos, licenseCheckSettings, licenseChecks, type TenantTx } from "@malerhub/db";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { FileStorage } from "@/server/storage/types";
import { DEFAULT_SETTINGS, type LicenseSettings } from "./domain";

/** Gemeinsame Abfragen für Anwendungsfälle (Rolle app_user) und Job (Rolle job_service). */

type Side = "front" | "back";

export interface ApprovedFacts {
  checkedOn: string;
  reviewerName: string;
  licenseClasses: string[];
  licenseExpiresOn: string | null;
}

/** Für den Job zusätzlich: welche Kontrolle und ob schon vor dem Ablauf gewarnt wurde. */
export type LatestApproved = ApprovedFacts & { id: string; expiryWarnedAt: Date | null };

export async function loadSettings(tx: TenantTx): Promise<LicenseSettings> {
  const [row] = await tx.select().from(licenseCheckSettings);
  return row ?? DEFAULT_SETTINGS;
}

/** Nicht verworfene Fotoseiten je Kontrolle. */
export async function sidesByCheck(tx: TenantTx, checkIds: string[]): Promise<Map<string, Set<Side>>> {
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
export async function latestApprovedByUser(
  tx: TenantTx,
  userIds?: string[],
): Promise<Map<string, LatestApproved>> {
  const rows = await tx
    .selectDistinctOn([licenseChecks.userId], {
      id: licenseChecks.id,
      userId: licenseChecks.userId,
      checkedOn: licenseChecks.checkedOn,
      expiryWarnedAt: licenseChecks.expiryWarnedAt,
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
        id: r.id,
        checkedOn: r.checkedOn ?? "",
        expiryWarnedAt: r.expiryWarnedAt,
        reviewerName: r.reviewerName ?? "",
        licenseClasses: r.licenseClasses ?? [],
        licenseExpiresOn: r.licenseExpiresOn,
      },
    ]),
  );
}

/**
 * Fotos löschen: erst die Datei, dann die (verworfene) Zeile. Schlägt eine Datei fehl, bleibt ihre
 * Zeile stehen und der nächste Job-Lauf versucht es erneut.
 */
export async function deletePhotoFiles(
  storage: FileStorage,
  keys: string[],
  inTenant: (fn: (tx: TenantTx) => Promise<unknown>) => Promise<unknown>,
): Promise<number> {
  const results = await Promise.allSettled(keys.map((key) => storage.delete(key)));
  const deleted = keys.filter((_, i) => results[i]?.status === "fulfilled");
  if (deleted.length < keys.length) {
    console.warn(
      `Führerscheinkontrolle: ${keys.length - deleted.length} Foto(s) nicht gelöscht, neuer Versuch folgt`,
    );
  }
  if (deleted.length > 0) {
    await inTenant((tx) =>
      tx
        .delete(licenseCheckPhotos)
        .where(
          and(inArray(licenseCheckPhotos.storageKey, deleted), isNotNull(licenseCheckPhotos.discardedAt)),
        ),
    );
  }
  return deleted.length;
}

/** Nur die Nachweis-Felder (für Anzeige und PDF, ohne interne Job-Felder). */
export const approvedFacts = (latest: LatestApproved | null | undefined): ApprovedFacts | null =>
  latest
    ? {
        checkedOn: latest.checkedOn,
        reviewerName: latest.reviewerName,
        licenseClasses: latest.licenseClasses,
        licenseExpiresOn: latest.licenseExpiresOn,
      }
    : null;
