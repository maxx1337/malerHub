import {
  licenseCheckPhotos,
  licenseChecks,
  licenseDrivers,
  pushSubscriptions,
  type TenantTx,
  tenantAppUrl,
  users,
} from "@malerhub/db";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { Mailer } from "@/server/mail";
import type { PushSender } from "@/server/push-delivery";
import type { FileStorage } from "@/server/storage/types";
import { holdQuiet } from "../quiet-hours";
import {
  daysSince,
  deadlineStart,
  expiresSoon,
  isSubmitted,
  MODULE_ID,
  needsNewCheck,
  retainUntil,
  today,
} from "./domain";
import { deletePhotoFiles, latestApprovedByUser, loadSettings, sidesByCheck } from "./queries";

/**
 * Job „Führerscheinkontrolle“ (pg-boss, z. B. alle 30 Minuten). Idempotent: jede Benachrichtigung
 * wird vor dem Senden in der Datenbank vermerkt (bedingtes UPDATE … WHERE <Spalte> IS NULL) und
 * dadurch genau einmal ausgelöst, auch bei parallelen oder wiederholten Läufen. Senden passiert
 * nach dem Commit; schlägt es fehl, wird nicht erneut gesendet (lieber eine Erinnerung zu wenig
 * als doppelte Nachrichten).
 */
export interface LicenseJobDeps {
  jobs: JobsDatabase;
  storage: FileStorage;
  mailer: Mailer;
  push: PushSender | null;
  appUrl: string;
  now?: () => Date;
}

export interface TickSummary {
  tenants: number;
  created: number;
  pushed: number;
  mails: number;
  photosDeleted: number;
  resultsDeleted: number;
}

const URL = "/fuehrerschein";
export const MESSAGES = {
  task: {
    title: "Führerscheinkontrolle",
    body: "Bitte fotografieren Sie Ihren Führerschein (Vorder- und Rückseite).",
    url: URL,
  },
  reminder: {
    title: "Erinnerung: Führerscheinkontrolle",
    body: "Die Führerscheinkontrolle ist noch offen. Es dauert nur eine Minute.",
    url: URL,
  },
  rejected: {
    title: "Führerscheinkontrolle",
    body: "Die Fotos reichen leider nicht. Bitte noch einmal fotografieren.",
    url: URL,
  },
  expiry: {
    title: "Führerschein läuft bald ab",
    body: "Ihr Führerschein läuft bald ab. Bitte melden Sie sich im Büro.",
    url: URL,
  },
} satisfies Record<string, PushMessage>;

type MessageKind = keyof typeof MESSAGES;
/** Je Person höchstens eine Nachricht pro Lauf: die wichtigste. */
const PRIORITY: MessageKind[] = ["rejected", "reminder", "task", "expiry"];

/** Nur bei Fehlern im Dateilöschen bleibt eine Datei länger liegen; Uploads laufen nie so lange. */
const ORPHAN_AFTER_MS = 60 * 60 * 1000;

export function storagePrefix(tenantId: string): string {
  return `license-check/${tenantId}/`;
}

export async function runLicenseCheckTick(deps: LicenseJobDeps): Promise<TickSummary> {
  const summary: TickSummary = {
    tenants: 0,
    created: 0,
    pushed: 0,
    mails: 0,
    photosDeleted: 0,
    resultsDeleted: 0,
  };
  let failed = 0;
  for (const tenantId of await deps.jobs.activeTenants(MODULE_ID)) {
    try {
      await tickTenant(deps, tenantId, summary);
      summary.tenants++;
    } catch (error) {
      failed++;
      // Nur IDs und Fehlerart loggen, keine Inhalte.
      console.error(
        `Führerscheinkontrolle: Lauf für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`,
      );
    }
  }
  // Wiederholung durch pg-boss ist unbedenklich (idempotent).
  if (failed > 0) throw new Error(`Führerscheinkontrolle: ${failed} Betrieb(e) fehlgeschlagen`);
  return summary;
}

interface Claims {
  messages: Map<string, MessageKind>;
  escalated: number;
  expiring: number;
  responsibleEmail: string | null;
  created: number;
}

async function tickTenant(deps: LicenseJobDeps, tenantId: string, summary: TickSummary): Promise<void> {
  const now = deps.now?.() ?? new Date();
  const claims = await deps.jobs.withTenant(tenantId, (tx) => claimNotifications(tx, tenantId, now));
  summary.created += claims.created;

  if (deps.push && claims.messages.size > 0) {
    // Pflicht-Hinweise sind nicht abschaltbar, warten aber die Ruhezeit ab (ADR 0029).
    const userIds = (
      await deps.jobs.withTenant(tenantId, (tx) =>
        holdQuiet(
          tx,
          tenantId,
          [...claims.messages.keys()].map((id) => ({ id })),
          now,
        ),
      )
    ).map((p) => p.id);
    const subs =
      userIds.length === 0
        ? []
        : await deps.jobs.withTenant(tenantId, (tx) =>
            tx
              .select({
                userId: pushSubscriptions.userId,
                endpoint: pushSubscriptions.endpoint,
                p256dh: pushSubscriptions.p256dh,
                auth: pushSubscriptions.auth,
              })
              .from(pushSubscriptions)
              .where(inArray(pushSubscriptions.userId, userIds)),
          );
    const expired: string[] = [];
    for (const kind of PRIORITY) {
      const targets = subs.filter((s) => claims.messages.get(s.userId) === kind);
      if (targets.length === 0) continue;
      const result = await deps.push(targets, MESSAGES[kind]);
      summary.pushed += result.sent;
      expired.push(...result.expired);
    }
    if (expired.length > 0) {
      await deps.jobs.withTenant(tenantId, (tx) =>
        tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, expired)),
      );
    }
  }

  if ((claims.escalated > 0 || claims.expiring > 0) && claims.responsibleEmail) {
    const appUrl = await deps.jobs.withTenant(tenantId, (tx) => tenantAppUrl(tx, tenantId, deps.appUrl));
    await deps.mailer.send(escalationMail(claims, appUrl));
    summary.mails++;
  }

  summary.photosDeleted += await deleteDiscardedAndOrphanedPhotos(deps, tenantId, now);
  summary.resultsDeleted += await deps.jobs.withTenant(tenantId, (tx) => deleteExpiredResults(tx, now));
}

/**
 * Geprüfte Kontrollen nach Ablauf der Aufbewahrung löschen (`retainUntil`). Die jeweils letzte
 * Kontrolle eingetragener Fahrer bleibt immer (Grundlage für die nächste Fälligkeit).
 */
async function deleteExpiredResults(tx: TenantTx, now: Date): Promise<number> {
  const { intervalMonths } = await loadSettings(tx);
  const day = today(now);
  const drivers = await tx.select({ userId: licenseDrivers.userId }).from(licenseDrivers);
  const keep = new Set(
    [
      ...(
        await latestApprovedByUser(
          tx,
          drivers.map((d) => d.userId),
        )
      ).values(),
    ].map((l) => l.id),
  );
  const approved = await tx
    .select({ id: licenseChecks.id, checkedOn: licenseChecks.checkedOn })
    .from(licenseChecks)
    .where(eq(licenseChecks.status, "approved"));
  const expired = approved
    .filter((c) => c.checkedOn && !keep.has(c.id) && retainUntil(c.checkedOn, intervalMonths) < day)
    .map((c) => c.id);
  if (expired.length === 0) return 0;
  const deleted = await tx
    .delete(licenseChecks)
    .where(and(inArray(licenseChecks.id, expired), eq(licenseChecks.status, "approved")))
    .returning({ id: licenseChecks.id });
  return deleted.length;
}

/** Ohne Namen: E-Mails laufen über einen externen Dienst. Details nur in der App. */
export function escalationMail(
  claims: Pick<Claims, "escalated" | "expiring" | "responsibleEmail">,
  appUrl: string,
) {
  const lines = ["Hallo,", ""];
  if (claims.escalated > 0) {
    lines.push(`${claims.escalated} Führerscheinkontrolle(n) sind überfällig (keine Fotos eingereicht).`);
  }
  if (claims.expiring > 0) lines.push(`${claims.expiring} Führerschein(e) laufen bald ab.`);
  lines.push("", `Details in MalerHub: ${new globalThis.URL(URL, appUrl).toString()}`, "", "MalerHub");
  return {
    to: claims.responsibleEmail ? [claims.responsibleEmail] : [],
    subject: "Führerscheinkontrolle: Handlungsbedarf",
    text: lines.join("\n"),
  };
}

/** E-Mail der zuständigen Person, wenn sie aktiv ist und eine hat. */
async function responsibleAddress(tx: TenantTx, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const [person] = await tx
    .select({ email: users.email, status: users.status })
    .from(users)
    .where(eq(users.id, userId));
  return person?.status === "active" ? (person.email ?? null) : null;
}

async function claimNotifications(tx: TenantTx, tenantId: string, now: Date): Promise<Claims> {
  const settings = await loadSettings(tx);
  const day = today(now);

  // Fahrer mit aktiver Anmeldung (gesperrte Personen bekommen nichts).
  const drivers = await tx
    .select({ userId: licenseDrivers.userId })
    .from(licenseDrivers)
    .innerJoin(users, eq(users.id, licenseDrivers.userId))
    .where(eq(users.status, "active"));
  const driverIds = drivers.map((d) => d.userId);
  if (driverIds.length === 0) return emptyClaims();

  const approvedByUser = await latestApprovedByUser(tx, driverIds);
  const approved = [...approvedByUser.values()];

  // 1. Fällige Kontrollen anlegen (eindeutiger Index: höchstens eine offene je Person).
  const due = driverIds.filter((userId) => {
    const latest = approvedByUser.get(userId);
    return needsNewCheck(latest, settings.intervalMonths, day);
  });
  const created =
    due.length === 0
      ? []
      : await tx
          .insert(licenseChecks)
          .values(due.map((userId) => ({ tenantId, userId })))
          .onConflictDoNothing()
          .returning({ id: licenseChecks.id });

  // 2. Offene Kontrollen und eingereichte Fotos.
  const open = await tx
    .select()
    .from(licenseChecks)
    .where(and(eq(licenseChecks.status, "open"), inArray(licenseChecks.userId, driverIds)));
  const sides = await sidesByCheck(
    tx,
    open.map((c) => c.id),
  );
  const waiting = open.filter((c) => !isSubmitted({ sides: sides.get(c.id) ?? new Set() }));
  const age = (c: { createdAt: Date; rejectedAt: Date | null }) => daysSince(deadlineStart(c), now);

  const messages = new Map<string, MessageKind>();
  const want = (userId: string, kind: MessageKind) => {
    const current = messages.get(userId);
    if (!current || PRIORITY.indexOf(kind) < PRIORITY.indexOf(current)) messages.set(userId, kind);
  };

  // 3. Stufen vermerken (je Stufe genau einmal).
  const claim = async (
    ids: string[],
    stage: "notifiedAt" | "firstReminderAt" | "secondReminderAt" | "escalatedAt" | "expiryWarnedAt",
  ) => {
    if (ids.length === 0) return [];
    return tx
      .update(licenseChecks)
      .set({ [stage]: now })
      .where(and(inArray(licenseChecks.id, ids), isNull(licenseChecks[stage])))
      .returning({ userId: licenseChecks.userId });
  };

  for (const row of await claim(
    open.filter((c) => !c.notifiedAt).map((c) => c.id),
    "notifiedAt",
  )) {
    want(row.userId, "task");
  }
  for (const [days, column] of [
    [settings.firstReminderDays, "firstReminderAt"],
    [settings.secondReminderDays, "secondReminderAt"],
  ] as const) {
    const ids = waiting.filter((c) => age(c) >= days).map((c) => c.id);
    for (const row of await claim(ids, column)) want(row.userId, "reminder");
  }
  // Eskalation nur vermerken, wenn jemand die Mail bekommt; sonst später nachholen.
  const responsibleEmail = await responsibleAddress(tx, settings.responsibleUserId);
  const escalated = responsibleEmail
    ? await claim(
        waiting.filter((c) => age(c) >= settings.escalationDays).map((c) => c.id),
        "escalatedAt",
      )
    : [];

  // Abgelehnt: Hinweis „neu fotografieren“ (bedingt auf den letzten Ablehnungszeitpunkt).
  const rejectedIds = waiting.filter((c) => c.rejectedAt).map((c) => c.id);
  if (rejectedIds.length > 0) {
    const rows = await tx
      .update(licenseChecks)
      .set({ rejectionNotifiedAt: now })
      .where(
        and(
          inArray(licenseChecks.id, rejectedIds),
          isNotNull(licenseChecks.rejectedAt),
          sql`(${licenseChecks.rejectionNotifiedAt} is null or ${licenseChecks.rejectionNotifiedAt} < ${licenseChecks.rejectedAt})`,
        ),
      )
      .returning({ userId: licenseChecks.userId });
    for (const row of rows) want(row.userId, "rejected");
  }

  // 4. Ablaufwarnung (letzte geprüfte Kontrolle, einmal je Kontrolle).
  const expiring = await claim(
    approved
      .filter((a) => !a.expiryWarnedAt && expiresSoon(a.licenseExpiresOn, settings.expiryWarningDays, day))
      .map((a) => a.id),
    "expiryWarnedAt",
  );
  for (const row of expiring) want(row.userId, "expiry");

  return {
    messages,
    escalated: escalated.length,
    expiring: expiring.length,
    responsibleEmail,
    created: created.length,
  };
}

const emptyClaims = (): Claims => ({
  messages: new Map(),
  escalated: 0,
  expiring: 0,
  responsibleEmail: null,
  created: 0,
});

/**
 * Verworfene Fotos endgültig löschen (Datei, dann Zeile) und Dateien ohne Datenbankeintrag entfernen
 * (z. B. nach abgebrochenem Upload oder gelöschter Person).
 */
async function deleteDiscardedAndOrphanedPhotos(
  deps: LicenseJobDeps,
  tenantId: string,
  now: Date,
): Promise<number> {
  const rows = await deps.jobs.withTenant(tenantId, (tx) =>
    tx
      .select({ key: licenseCheckPhotos.storageKey, discardedAt: licenseCheckPhotos.discardedAt })
      .from(licenseCheckPhotos),
  );
  const known = new Set(rows.map((r) => r.key));
  const deleted = await deletePhotoFiles(
    deps.storage,
    rows.filter((r) => r.discardedAt).map((r) => r.key),
    (fn) => deps.jobs.withTenant(tenantId, fn),
  );
  let orphans = 0;
  for (const object of await deps.storage.list(storagePrefix(tenantId))) {
    if (known.has(object.key) || now.getTime() - object.lastModified.getTime() < ORPHAN_AFTER_MS) continue;
    await deps.storage.delete(object.key);
    orphans++;
  }
  return deleted + orphans;
}
