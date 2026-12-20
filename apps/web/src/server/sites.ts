import { authorize } from "@malerhub/auth";
import { type AppDatabase, customers, sites, type TenantContext, writeAudit } from "@malerhub/db";
import { and, asc, desc, eq, ilike, or, type SQL, sql } from "drizzle-orm";
import { likePattern } from "@/modules/search";
import { assignedToSiteSql } from "./site-plan";

export type SiteListItem = {
  id: string;
  number: string;
  name: string;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  active: boolean;
  startDate: string | null;
  endDate: string | null;
  /** Nur für Büro, Geschäftsführung und Admin (RLS auf `customers`), sonst `null`. */
  customerName: string | null;
};

export const SITE_LIST_LIMIT = 200;

/** Spalte nur für Baustellen, auf denen die Person eingeplant ist (heute bis in 7 Tagen), sonst `null`. */
const visibleWhenAssigned = (column: typeof sites.street | typeof sites.postalCode, userId: string) =>
  sql<string | null>`case when ${assignedToSiteSql(userId)} then ${column} end`;

/** Spalten, nach denen die Büro-Tabelle sortiert werden kann. */
export const SITE_SORTS = ["number", "name", "city", "customer", "period", "status"] as const;
export type SiteSort = (typeof SITE_SORTS)[number];
export const isSiteSort = (v: unknown): v is SiteSort => SITE_SORTS.includes(v as SiteSort);

/**
 * Baustellen des eigenen Betriebs (aus WinWorker). Suche über Nummer, Bezeichnung, Ort und Straße.
 * Was die Rolle sieht, begrenzt RLS: Baustelle nur aktive und ohne Kunden.
 *
 * Baustelle zusätzlich ohne Straße und PLZ (auch nicht als Suchfeld): Bei Privatkunden ist das die
 * Wohnadresse. Ausnahme: Baustellen, auf denen die Person heute oder in den nächsten Tagen eingeplant ist
 * (Zuordnung Konto ↔ WinWorker-Mitarbeiter, ADR 0032): dort Straße und PLZ in der Anzeige, aber weiter nicht
 * als Suchfeld.
 * Werden Kundennamen angezeigt, wird das protokolliert (nur Anzahl, keine Namen oder IDs).
 */
export async function listSites(
  db: AppDatabase,
  ctx: TenantContext,
  opts: { query?: string; includeInactive?: boolean; sort?: SiteSort; descending?: boolean } = {},
): Promise<SiteListItem[]> {
  authorize(ctx, "sites.view");
  const q = opts.query?.trim().slice(0, 100) ?? "";
  const withAddress = ctx.role !== "worker";
  const dir = opts.descending ? desc : asc;
  // Nummern sind Text, aber meist fortlaufend: erst nach Länge, dann nach Text sortieren.
  const sortOrder: SQL[] =
    opts.sort === "name"
      ? [dir(sql`lower(${sites.name})`)]
      : opts.sort === "city"
        ? [sql`${dir(sql`lower(${sites.city})`)} nulls last`]
        : opts.sort === "customer"
          ? [sql`${dir(sql`lower(${customers.name})`)} nulls last`]
          : opts.sort === "period"
            ? [sql`${dir(sites.startDate)} nulls last`]
            : opts.sort === "number"
              ? [dir(sql`length(${sites.number})`), dir(sites.number)]
              : [];
  return db.withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        id: sites.id,
        number: sites.number,
        name: sites.name,
        street: withAddress ? sites.street : visibleWhenAssigned(sites.street, ctx.userId),
        postalCode: withAddress ? sites.postalCode : visibleWhenAssigned(sites.postalCode, ctx.userId),
        city: sites.city,
        active: sites.active,
        startDate: sites.startDate,
        endDate: sites.endDate,
        customerName: customers.name,
      })
      .from(sites)
      .leftJoin(
        customers,
        and(eq(customers.tenantId, sites.tenantId), eq(customers.externalId, sites.customerExternalId)),
      )
      .where(
        and(
          opts.includeInactive ? undefined : eq(sites.active, true),
          q === ""
            ? undefined
            : or(
                ilike(sites.number, likePattern(q)),
                ilike(sites.name, likePattern(q)),
                ilike(sites.city, likePattern(q)),
                withAddress ? ilike(sites.street, likePattern(q)) : undefined,
              ),
        ),
      )
      // Aktive zuerst (Spalte „Status“ absteigend: Abgeschlossene zuerst). Ohne Wunsch: neueste
      // Nummern oben (Nummern sind meist fortlaufend).
      .orderBy(
        opts.sort === "status" && opts.descending ? asc(sites.active) : desc(sites.active),
        ...(sortOrder.length > 0 ? sortOrder : [desc(sql`length(${sites.number})`), desc(sites.number)]),
        asc(sites.name),
      )
      .limit(SITE_LIST_LIMIT);
    const customerNames = rows.filter((r) => r.customerName !== null).length;
    if (customerNames > 0) {
      await writeAudit(tx, { action: "view", entityType: "customer", details: { count: customerNames } });
    }
    return rows;
  });
}

export type SiteDetail = SiteListItem & {
  /**
   * Straße und PLZ sind verborgen (Wohnadressen von Privatkunden, ADR 0024), solange die Person nicht auf der
   * Baustelle eingeplant ist (ADR 0032).
   */
  addressHidden: boolean;
};

/**
 * Eine Baustelle für die Detailseite. `null` = unbekannt oder kein Zugriff (RLS: Baustelle nur
 * aktive; Kunde nur Büro, Geschäftsführung, Admin). Kundenname ansehen wird protokolliert.
 */
export async function getSite(db: AppDatabase, ctx: TenantContext, id: string): Promise<SiteDetail | null> {
  authorize(ctx, "sites.view");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const withAddress = ctx.role !== "worker";
  return db.withTenant(ctx, async (tx) => {
    const [row] = await tx
      .select({
        id: sites.id,
        number: sites.number,
        name: sites.name,
        street: withAddress ? sites.street : visibleWhenAssigned(sites.street, ctx.userId),
        postalCode: withAddress ? sites.postalCode : visibleWhenAssigned(sites.postalCode, ctx.userId),
        city: sites.city,
        active: sites.active,
        startDate: sites.startDate,
        endDate: sites.endDate,
        customerName: customers.name,
        addressVisible: withAddress ? sql<boolean>`true` : sql<boolean>`${assignedToSiteSql(ctx.userId)}`,
      })
      .from(sites)
      .leftJoin(
        customers,
        and(eq(customers.tenantId, sites.tenantId), eq(customers.externalId, sites.customerExternalId)),
      )
      .where(eq(sites.id, id));
    if (!row) return null;
    if (row.customerName !== null) {
      await writeAudit(tx, { action: "view", entityType: "customer", details: { count: 1 } });
    }
    const { addressVisible, ...site } = row;
    return { ...site, addressHidden: !addressVisible };
  });
}

export interface SiteHit {
  id: string;
  number: string;
  name: string;
  city: string | null;
  active: boolean;
}

/**
 * Kurze Trefferliste für die Suche: Nummer, Bezeichnung, Ort (ohne Straße und Kunde, daher kein
 * Protokoll). Baustelle sieht per RLS nur aktive.
 */
export async function searchSites(
  db: AppDatabase,
  ctx: TenantContext,
  query: string,
  limit: number,
): Promise<SiteHit[]> {
  authorize(ctx, "sites.view");
  const pattern = likePattern(query);
  return db.withTenant(ctx, (tx) =>
    tx
      .select({
        id: sites.id,
        number: sites.number,
        name: sites.name,
        city: sites.city,
        active: sites.active,
      })
      .from(sites)
      .where(or(ilike(sites.number, pattern), ilike(sites.name, pattern), ilike(sites.city, pattern)))
      .orderBy(desc(sites.active), desc(sql`length(${sites.number})`), desc(sites.number))
      .limit(limit),
  );
}
