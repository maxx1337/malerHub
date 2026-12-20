import {
  type AppDatabase,
  employeeLinks,
  licenseCheckPhotos,
  licenseChecks,
  licenseDrivers,
  pushMutes,
  pushQuietHours,
  pushSubscriptions,
  reports,
  siteAssignments,
  sites,
  type TenantContext,
  userPermissions,
  writeAudit,
} from "@malerhub/db";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { formatMinute } from "@/modules/quiet-hours";
import { KIND_LABEL } from "@/modules/reports/domain";
import { myAccount } from "./account";
import { GRANT_LABELS } from "./rights";

const isGrantLabel = (p: string): p is keyof typeof GRANT_LABELS => Object.hasOwn(GRANT_LABELS, p);

/** Dateiname des Downloads (ohne Namen der Person). */
export const EXPORT_FILENAME = "malerhub-meine-daten.json";

const day = (d: Date | null) => d?.toISOString() ?? null;

/**
 * „Meine Daten herunterladen“ (Art. 15 Abs. 3 und Art. 20 DSGVO, für den Alltag): alles, was
 * MalerHub zur angemeldeten Person selbst gespeichert hat, als JSON. Nur eigene Zeilen, auch wenn
 * die Rolle per RLS mehr sehen dürfte. Nicht enthalten: Zeitpunkte von Anmeldungen (die App darf sie
 * nicht lesen), Fotos (nur Anzahl, Fotos sieht die Person in der App), das Audit-Log (vollständige
 * Auskunft über den Betrieb). Enthalten sind auch die Zuordnung zu einem WinWorker-Mitarbeiter und die
 * eigene Einteilung auf Baustellen. Der Download wird protokolliert (ohne Inhalte).
 */
export async function myDataExport(db: AppDatabase, ctx: TenantContext, sessionId: string, now = new Date()) {
  const account = await myAccount(db, ctx, sessionId);
  if (!account) return null;
  return db.withTenant(ctx, async (tx) => {
    const [devices] = await tx
      .select({ n: count() })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, ctx.userId));
    const mutes = await tx
      .select({ topic: pushMutes.topic })
      .from(pushMutes)
      .where(eq(pushMutes.userId, ctx.userId))
      .orderBy(asc(pushMutes.topic));
    const [quiet] = await tx
      .select({
        enabled: pushQuietHours.enabled,
        startMinute: pushQuietHours.startMinute,
        endMinute: pushQuietHours.endMinute,
        weekends: pushQuietHours.weekends,
      })
      .from(pushQuietHours)
      .where(eq(pushQuietHours.userId, ctx.userId));
    const [driver] = await tx
      .select({ requiredClasses: licenseDrivers.requiredClasses, createdAt: licenseDrivers.createdAt })
      .from(licenseDrivers)
      .where(eq(licenseDrivers.userId, ctx.userId));
    const checks = await tx
      .select({
        status: licenseChecks.status,
        createdAt: licenseChecks.createdAt,
        checkedOn: licenseChecks.checkedOn,
        reviewerName: licenseChecks.reviewerName,
        licenseClasses: licenseChecks.licenseClasses,
        licenseExpiresOn: licenseChecks.licenseExpiresOn,
        rejectionReason: licenseChecks.rejectionReason,
        rejectedAt: licenseChecks.rejectedAt,
      })
      .from(licenseChecks)
      .where(eq(licenseChecks.userId, ctx.userId))
      .orderBy(asc(licenseChecks.createdAt));
    const [photos] = await tx
      .select({ n: count() })
      .from(licenseCheckPhotos)
      .where(and(eq(licenseCheckPhotos.userId, ctx.userId), isNull(licenseCheckPhotos.discardedAt)));
    const myReports = await tx
      .select({
        kind: reports.kind,
        text: reports.text,
        status: reports.status,
        createdAt: reports.createdAt,
        doneAt: reports.doneAt,
        reply: reports.reply,
        photoKey: reports.photoKey,
        siteNumber: sites.number,
        siteName: sites.name,
      })
      .from(reports)
      .leftJoin(sites, eq(sites.id, reports.siteId))
      .where(eq(reports.createdBy, ctx.userId))
      .orderBy(asc(reports.createdAt));
    const grants = await tx
      .select({ permission: userPermissions.permission })
      .from(userPermissions)
      .where(eq(userPermissions.userId, ctx.userId));
    // WinWorker-Zuordnung und eigene Einteilung (Zeitfenster aus dem letzten Abgleich, ADR 0032).
    const [link] = await tx
      .select({ employeeExternalId: employeeLinks.employeeExternalId, createdAt: employeeLinks.createdAt })
      .from(employeeLinks)
      .where(eq(employeeLinks.userId, ctx.userId));
    const assignments = link
      ? await tx
          .select({
            startDate: siteAssignments.startDate,
            endDate: siteAssignments.endDate,
            siteNumber: sites.number,
            siteName: sites.name,
          })
          .from(siteAssignments)
          .leftJoin(
            sites,
            and(
              eq(sites.tenantId, siteAssignments.tenantId),
              eq(sites.externalId, siteAssignments.siteExternalId),
            ),
          )
          .where(eq(siteAssignments.employeeExternalId, link.employeeExternalId))
          .orderBy(asc(siteAssignments.startDate), asc(siteAssignments.siteExternalId))
      : [];
    await writeAudit(tx, { action: "export", entityType: "user", entityId: ctx.userId });

    return {
      erstellt: now.toISOString(),
      hinweis:
        "Daten, die MalerHub zu Ihrer Person gespeichert hat. Nicht enthalten: Zeitpunkte von Anmeldungen (werden von der App nicht ausgewertet), Fotos (nur Anzahl) und das Protokoll. Vollständige Auskunft gibt Ihr Betrieb.",
      person: {
        name: account.displayName,
        email: account.email,
        rolle: account.roleLabel,
        betrieb: account.tenantName,
      },
      // Zusätzlich freigeschaltete Rechte nur für diese Person (ADR 0031).
      zustaendigkeiten: grants.flatMap((g) =>
        isGrantLabel(g.permission) ? [GRANT_LABELS[g.permission].label] : [],
      ),
      anmeldung: {
        angemeldeteGeraete: account.sessions.length,
        passkeys: account.passkeys.map((p) => ({
          name: p.name,
          synchronisiert: p.synced,
          angelegt: day(p.createdAt),
        })),
        geraeteMitBenachrichtigungen: devices?.n ?? 0,
        benachrichtigungenAus: mutes.map((m) => m.topic),
        ruhezeit: quiet
          ? {
              an: quiet.enabled,
              von: formatMinute(quiet.startMinute),
              bis: formatMinute(quiet.endMinute),
              wochenende: quiet.weekends,
            }
          : "Standard (20:00 bis 06:00 Uhr und Wochenende)",
      },
      fuehrerscheinkontrolle: driver
        ? {
            erforderlicheKlassen: driver.requiredClasses,
            seit: day(driver.createdAt),
            gespeicherteFotos: photos?.n ?? 0,
            kontrollen: checks.map((c) => ({
              status: c.status === "approved" ? "bestätigt" : c.rejectedAt ? "abgelehnt" : "offen",
              angelegt: day(c.createdAt),
              geprueftAm: c.checkedOn,
              geprueftVon: c.reviewerName,
              klassen: c.licenseClasses,
              gueltigBis: c.licenseExpiresOn,
              abgelehntAm: day(c.rejectedAt),
              ablehnungsgrund: c.rejectionReason,
            })),
          }
        : null,
      winworker: link
        ? {
            mitarbeiterSchluessel: link.employeeExternalId,
            zugeordnetSeit: day(link.createdAt),
            einteilung: assignments.map((a) => ({
              baustelle: a.siteNumber ? `${a.siteNumber} – ${a.siteName}` : null,
              von: a.startDate,
              bis: a.endDate,
            })),
          }
        : null,
      meldungen: myReports.map((r) => ({
        art: KIND_LABEL[r.kind],
        text: r.text,
        baustelle: r.siteNumber ? `${r.siteNumber} – ${r.siteName}` : null,
        status: r.status === "open" ? "offen" : "erledigt",
        gemeldet: day(r.createdAt),
        erledigt: day(r.doneAt),
        antwortVomBuero: r.reply,
        mitFoto: r.photoKey !== null,
      })),
    };
  });
}

export type MyDataExport = NonNullable<Awaited<ReturnType<typeof myDataExport>>>;
