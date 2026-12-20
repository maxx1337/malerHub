import {
  type AppDatabase,
  DEFAULT_QUIET_HOURS,
  pushQuietHours,
  type TenantContext,
  type TenantTx,
} from "@malerhub/db";
import { and, inArray, isNotNull, sql } from "drizzle-orm";
import * as z from "zod";

/**
 * Ruhezeiten für Benachrichtigungen (ADR 0029). Reine Zeitlogik in deutscher Zeit, dazu Lesen und
 * Speichern der eigenen Einstellung (App) und Zurückhalten/Freigeben (Jobs).
 */
export interface QuietHours {
  enabled: boolean;
  startMinute: number;
  endMinute: number;
  weekends: boolean;
}

export const DEFAULT_QUIET: QuietHours = DEFAULT_QUIET_HOURS;

const berlin = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Wochentag und Minute nach Mitternacht in deutscher Zeit. */
export function berlinClock(now: Date): { weekday: string; minute: number } {
  const parts = Object.fromEntries(berlin.formatToParts(now).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday ?? "", minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Ist jetzt Ruhezeit? Beginn gehört dazu, Ende nicht; Ende vor Beginn = über Nacht; gleich = nur Wochenende. */
export function isQuietAt(q: QuietHours, now: Date): boolean {
  if (!q.enabled) return false;
  const { weekday, minute } = berlinClock(now);
  if (q.weekends && (weekday === "Sat" || weekday === "Sun")) return true;
  if (q.startMinute === q.endMinute) return false;
  return q.startMinute < q.endMinute
    ? minute >= q.startMinute && minute < q.endMinute
    : minute >= q.startMinute || minute < q.endMinute;
}

/** „20:00“ ↔ Minuten. */
export const formatMinute = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const parseTime = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Bitte eine Uhrzeit wie 20:00 eingeben.")
  .transform(parseTime);

export const quietHoursInput = z.object({
  enabled: z.boolean(),
  start: time,
  end: time,
  weekends: z.boolean(),
});

/** Eigene Ruhezeit (ohne Zeile: Standard). */
export async function myQuietHours(db: AppDatabase, ctx: TenantContext): Promise<QuietHours> {
  const [row] = await db.withTenant(ctx, (tx) =>
    tx
      .select({
        enabled: pushQuietHours.enabled,
        startMinute: pushQuietHours.startMinute,
        endMinute: pushQuietHours.endMinute,
        weekends: pushQuietHours.weekends,
      })
      .from(pushQuietHours),
  );
  return row ?? DEFAULT_QUIET;
}

/** Eigene Ruhezeit speichern (gilt für alle eigenen Geräte). */
export async function saveQuietHours(db: AppDatabase, ctx: TenantContext, q: QuietHours): Promise<void> {
  await db.withTenant(ctx, (tx) =>
    tx
      .insert(pushQuietHours)
      .values({ tenantId: ctx.tenantId, userId: ctx.userId, ...q })
      .onConflictDoUpdate({ target: pushQuietHours.userId, set: { ...q, updatedAt: sql`now()` } }),
  );
}

async function settingsOf(tx: TenantTx, ids: readonly string[]) {
  const rows =
    ids.length === 0
      ? []
      : await tx
          .select({
            userId: pushQuietHours.userId,
            enabled: pushQuietHours.enabled,
            startMinute: pushQuietHours.startMinute,
            endMinute: pushQuietHours.endMinute,
            weekends: pushQuietHours.weekends,
            heldAt: pushQuietHours.heldAt,
          })
          .from(pushQuietHours)
          .where(inArray(pushQuietHours.userId, [...ids]));
  return new Map(rows.map((r) => [r.userId, r]));
}

/**
 * Für Jobs: Wer hat gerade Ruhezeit? Nur lesen, nichts vermerken (anders als `holdQuiet`). Für
 * Erinnerungen: Sie bleiben fällig und kommen nach der Ruhezeit.
 */
export async function quietNow(tx: TenantTx, ids: readonly string[], now: Date): Promise<Set<string>> {
  const settings = await settingsOf(tx, ids);
  return new Set(ids.filter((id) => isQuietAt(settings.get(id) ?? DEFAULT_QUIET, now)));
}

/**
 * Für Jobs: Wer gerade Ruhezeit hat, bekommt jetzt keinen Push; vermerkt wird nur „seit wann etwas
 * wartet“ (`held_at`, erster Zeitpunkt bleibt). Gibt die Personen zurück, die jetzt einen Push bekommen.
 */
export async function holdQuiet<T extends { id: string }>(
  tx: TenantTx,
  tenantId: string,
  people: readonly T[],
  now: Date,
): Promise<T[]> {
  const settings = await settingsOf(
    tx,
    people.map((p) => p.id),
  );
  const quiet = people.filter((p) => isQuietAt(settings.get(p.id) ?? DEFAULT_QUIET, now));
  if (quiet.length > 0) {
    await tx
      .insert(pushQuietHours)
      .values(quiet.map((p) => ({ tenantId, userId: p.id, heldAt: now })))
      .onConflictDoUpdate({
        target: pushQuietHours.userId,
        set: { heldAt: sql`coalesce(${pushQuietHours.heldAt}, excluded.held_at)` },
      });
  }
  const off = new Set(quiet.map((p) => p.id));
  return people.filter((p) => !off.has(p.id));
}

/**
 * Für Jobs: Personen, deren Ruhezeit vorbei ist und für die etwas zurückgehalten wurde. Gibt sie frei
 * (bedingt, damit parallele Läufe nicht doppelt senden) und liefert ihre IDs.
 */
export async function releaseHeld(tx: TenantTx, now: Date): Promise<string[]> {
  const held = await tx
    .select({
      userId: pushQuietHours.userId,
      enabled: pushQuietHours.enabled,
      startMinute: pushQuietHours.startMinute,
      endMinute: pushQuietHours.endMinute,
      weekends: pushQuietHours.weekends,
    })
    .from(pushQuietHours)
    .where(isNotNull(pushQuietHours.heldAt));
  const due = held.filter((h) => !isQuietAt(h, now)).map((h) => h.userId);
  if (due.length === 0) return [];
  const claimed = await tx
    .update(pushQuietHours)
    .set({ heldAt: null })
    .where(and(inArray(pushQuietHours.userId, due), isNotNull(pushQuietHours.heldAt)))
    .returning({ userId: pushQuietHours.userId });
  return claimed.map((c) => c.userId);
}
