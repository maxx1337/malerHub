import { authorize } from "@malerhub/auth";
import { type AppDatabase, customers, sites, type TenantContext, writeAudit } from "@malerhub/db";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";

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

/** `%` und `_` in Suchtexten wörtlich nehmen. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Baustellen des eigenen Betriebs (aus WinWorker). Suche über Nummer, Bezeichnung, Ort und Straße.
 * Was die Rolle sieht, begrenzt RLS: Baustelle nur aktive und ohne Kunden.
 *
 * Baustelle zusätzlich ohne Straße und PLZ (auch nicht als Suchfeld): Bei Privatkunden ist das die
 * Wohnadresse. Gilt, bis es eine Zuordnung „meine Baustellen“ gibt (ADR 0024).
 * Werden Kundennamen angezeigt, wird das protokolliert (nur Anzahl, keine Namen oder IDs).
 */
export async function listSites(
  db: AppDatabase,
  ctx: TenantContext,
  opts: { query?: string; includeInactive?: boolean } = {},
): Promise<SiteListItem[]> {
  authorize(ctx, "sites.view");
  const q = opts.query?.trim().slice(0, 100) ?? "";
  const withAddress = ctx.role !== "worker";
  return db.withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        id: sites.id,
        number: sites.number,
        name: sites.name,
        street: withAddress ? sites.street : sql<string | null>`null`,
        postalCode: withAddress ? sites.postalCode : sql<string | null>`null`,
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
      // Aktive zuerst, neueste Nummern oben (Nummern sind meist fortlaufend).
      .orderBy(desc(sites.active), desc(sql`length(${sites.number})`), desc(sites.number), asc(sites.name))
      .limit(SITE_LIST_LIMIT);
    const customerNames = rows.filter((r) => r.customerName !== null).length;
    if (customerNames > 0) {
      await writeAudit(tx, { action: "view", entityType: "customer", details: { count: customerNames } });
    }
    return rows;
  });
}
