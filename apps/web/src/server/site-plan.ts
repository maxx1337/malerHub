import { authorize } from "@malerhub/auth";
import {
  type AppDatabase,
  ASSIGNED_LOOKAHEAD_DAYS,
  employeeLinks,
  siteAssignments,
  siteContacts,
  siteItems,
  siteMaterials,
  sites,
  type TenantContext,
  type TenantTx,
  writeAudit,
} from "@malerhub/db";
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";

/**
 * Einteilung, Ansprechpartner, Leistungen und Material je Baustelle (ADR 0032, Vertrag v1.1).
 * Regel „eingeplant“: die Person hat heute oder in den nächsten `ASSIGNED_LOOKAHEAD_DAYS` Tagen (deutsche
 * Zeit) eine Einteilung auf der Baustelle. Nur dann sehen Mitarbeitende Adresse und Ansprechpartner;
 * Büro, Geschäftsführung und Admin sehen beides immer (RLS, `site_contacts`).
 */

/** Heute in deutscher Zeit, wie in den Policies. */
const berlinToday = sql`(now() at time zone 'Europe/Berlin')::date`;
const lookahead = sql.raw(String(ASSIGNED_LOOKAHEAD_DAYS));
const inWindow = and(
  sql`${siteAssignments.startDate} <= ${berlinToday} + ${lookahead}`,
  sql`${siteAssignments.endDate} >= ${berlinToday}`,
);

/**
 * SQL-Bedingung „die handelnde Person ist auf dieser Baustelle eingeplant“, bezogen auf die Spalten von
 * `sites` in der äußeren Abfrage (qualifiziert, weil die Unterabfrage ebenfalls `tenant_id` kennt).
 */
export const assignedToSiteSql = (userId: string) => sql`exists (
  select 1 from site_assignments a
  join employee_links l on l.tenant_id = a.tenant_id and l.employee_external_id = a.employee_external_id
  where a.tenant_id = "sites"."tenant_id" and a.site_external_id = "sites"."external_id"
    and l.user_id = ${userId}
    and a.start_date <= ${berlinToday} + ${lookahead} and a.end_date >= ${berlinToday})`;

/** WinWorker-Schlüssel des Mitarbeiters, dem das Konto zugeordnet ist (`null` = nicht zugeordnet). */
async function ownEmployee(tx: TenantTx, ctx: TenantContext): Promise<string | null> {
  const [link] = await tx
    .select({ employeeExternalId: employeeLinks.employeeExternalId })
    .from(employeeLinks)
    .where(eq(employeeLinks.userId, ctx.userId));
  return link?.employeeExternalId ?? null;
}

export interface MyAssignment {
  id: string;
  siteId: string;
  siteNumber: string;
  siteName: string;
  /** `YYYY-MM-DD`. */
  startDate: string;
  endDate: string;
  /** Nur wenn heute bis in `ASSIGNED_LOOKAHEAD_DAYS` Tagen eingeplant, sonst `null`. */
  address: { street: string | null; postalCode: string | null; city: string | null } | null;
}

/**
 * Eigene Einteilung im Zeitraum (`from`/`to` einschließlich, `YYYY-MM-DD`), nach Datum und Baustelle sortiert.
 * `linked = false`, wenn das Konto noch keinem WinWorker-Mitarbeiter zugeordnet ist (dann nie Einträge).
 * Inaktive Baustellen fehlen für die Baustelle (RLS von `sites`).
 */
export async function myAssignments(
  db: AppDatabase,
  ctx: TenantContext,
  range: { from: string; to: string },
): Promise<{ linked: boolean; assignments: MyAssignment[] }> {
  authorize(ctx, "sites.view");
  return db.withTenant(ctx, async (tx) => {
    const employee = await ownEmployee(tx, ctx);
    if (!employee) return { linked: false, assignments: [] };
    const rows = await tx
      .select({
        id: siteAssignments.id,
        siteId: sites.id,
        siteNumber: sites.number,
        siteName: sites.name,
        startDate: siteAssignments.startDate,
        endDate: siteAssignments.endDate,
        street: sites.street,
        postalCode: sites.postalCode,
        city: sites.city,
        inWindow: sql<boolean>`coalesce(${inWindow}, false)`,
      })
      .from(siteAssignments)
      .innerJoin(
        sites,
        and(
          eq(sites.tenantId, siteAssignments.tenantId),
          eq(sites.externalId, siteAssignments.siteExternalId),
        ),
      )
      .where(
        and(
          eq(siteAssignments.employeeExternalId, employee),
          lte(siteAssignments.startDate, range.to),
          gte(siteAssignments.endDate, range.from),
        ),
      )
      .orderBy(asc(siteAssignments.startDate), asc(sites.number));
    return {
      linked: true,
      assignments: rows.map((r) => ({
        id: r.id,
        siteId: r.siteId,
        siteNumber: r.siteNumber,
        siteName: r.siteName,
        startDate: r.startDate,
        endDate: r.endDate,
        address: r.inWindow ? { street: r.street, postalCode: r.postalCode, city: r.city } : null,
      })),
    };
  });
}

export interface SiteAssignment {
  startDate: string;
  endDate: string;
}

/**
 * Ist die handelnde Person auf der Baustelle heute oder in den nächsten `ASSIGNED_LOOKAHEAD_DAYS` Tagen
 * eingeplant? Liefert die nächste solche Einteilung, sonst `null` (auch ohne Zuordnung zu einem Mitarbeiter).
 */
export async function siteAssignmentFor(
  db: AppDatabase,
  ctx: TenantContext,
  siteId: string,
): Promise<SiteAssignment | null> {
  authorize(ctx, "sites.view");
  if (!/^[0-9a-f-]{36}$/i.test(siteId)) return null;
  return db.withTenant(ctx, async (tx) => {
    const employee = await ownEmployee(tx, ctx);
    if (!employee) return null;
    const [row] = await tx
      .select({ startDate: siteAssignments.startDate, endDate: siteAssignments.endDate })
      .from(siteAssignments)
      .innerJoin(
        sites,
        and(
          eq(sites.tenantId, siteAssignments.tenantId),
          eq(sites.externalId, siteAssignments.siteExternalId),
        ),
      )
      .where(and(eq(sites.id, siteId), eq(siteAssignments.employeeExternalId, employee), inWindow))
      .orderBy(asc(siteAssignments.startDate))
      .limit(1);
    return row ?? null;
  });
}

/** WinWorker-Schlüssel der Baustelle (`null` = unbekannt oder für die Rolle nicht sichtbar). */
async function externalIdOf(tx: TenantTx, siteId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(siteId)) return null;
  const [site] = await tx.select({ externalId: sites.externalId }).from(sites).where(eq(sites.id, siteId));
  return site?.externalId ?? null;
}

export interface SiteContact {
  id: string;
  name: string;
  phone: string | null;
}

/**
 * Ansprechpartner der Baustelle (Name, Telefon). Mitarbeitende sehen sie nur bei eigener Einteilung
 * (RLS `site_contacts`). Das Ansehen wird protokolliert (nur Anzahl, keine Namen oder Nummern).
 */
export async function siteContactsFor(
  db: AppDatabase,
  ctx: TenantContext,
  siteId: string,
): Promise<SiteContact[]> {
  authorize(ctx, "sites.view");
  return db.withTenant(ctx, async (tx) => {
    const externalId = await externalIdOf(tx, siteId);
    if (!externalId) return [];
    const rows = await tx
      .select({ id: siteContacts.id, name: siteContacts.name, phone: siteContacts.phone })
      .from(siteContacts)
      .where(eq(siteContacts.siteExternalId, externalId))
      .orderBy(asc(siteContacts.name));
    if (rows.length > 0) {
      await writeAudit(tx, {
        action: "view",
        entityType: "site_contact",
        details: { count: rows.length },
      });
    }
    return rows;
  });
}

export interface SiteItem {
  id: string;
  position: string;
  title: string | null;
  shortText: string;
  quantity: number | null;
  unit: string | null;
}

const toNumber = (value: string | null) => (value === null ? null : Number(value));

/** Leistungen der Baustelle in Belegreihenfolge (ohne Preise). Sichtbar wie die Baustelle selbst. */
export async function siteItemsFor(db: AppDatabase, ctx: TenantContext, siteId: string): Promise<SiteItem[]> {
  authorize(ctx, "sites.view");
  return db.withTenant(ctx, async (tx) => {
    const externalId = await externalIdOf(tx, siteId);
    if (!externalId) return [];
    const rows = await tx
      .select({
        id: siteItems.id,
        position: siteItems.position,
        title: siteItems.title,
        shortText: siteItems.shortText,
        quantity: siteItems.quantity,
        unit: siteItems.unit,
      })
      .from(siteItems)
      .where(eq(siteItems.siteExternalId, externalId))
      .orderBy(asc(siteItems.sortOrder));
    return rows.map((r) => ({ ...r, quantity: toNumber(r.quantity) }));
  });
}

export interface SiteMaterial {
  id: string;
  /** Artikel in den Stammdaten (`null` bei freiem Text). */
  materialExternalId: string | null;
  name: string;
  quantity: number | null;
  unit: string | null;
}

/** Material der Baustelle (aufsummiert, ohne Preise). Sichtbar wie die Baustelle selbst. */
export async function siteMaterialsFor(
  db: AppDatabase,
  ctx: TenantContext,
  siteId: string,
): Promise<SiteMaterial[]> {
  authorize(ctx, "sites.view");
  return db.withTenant(ctx, async (tx) => {
    const externalId = await externalIdOf(tx, siteId);
    if (!externalId) return [];
    const rows = await tx
      .select({
        id: siteMaterials.id,
        materialExternalId: siteMaterials.materialExternalId,
        name: siteMaterials.name,
        quantity: siteMaterials.quantity,
        unit: siteMaterials.unit,
      })
      .from(siteMaterials)
      .where(eq(siteMaterials.siteExternalId, externalId))
      .orderBy(asc(siteMaterials.name));
    return rows.map((r) => ({ ...r, quantity: toNumber(r.quantity) }));
  });
}
