import { authorize } from "@malerhub/auth";
import {
  type AppDatabase,
  employeeLinks,
  employees,
  type TenantContext,
  type TenantTx,
  writeAudit,
} from "@malerhub/db";
import { and, asc, eq, ne } from "drizzle-orm";
import { manageableTarget, type Result } from "./team";

/**
 * Zuordnung App-Konto zu WinWorker-Mitarbeiter (ADR 0032). Admin und Büro setzen und lösen sie,
 * der Vorschlag per Namensgleichheit wird nie automatisch gesetzt. Audit nur mit IDs.
 */

export interface EmployeeOption {
  externalId: string;
  /** „Vorname Nachname“, bei vorhandener Personalnummer mit „(Nr. …)“. */
  label: string;
  /** Wer den Mitarbeiter schon zugeordnet hat (`null` = frei). */
  linkedUserId: string | null;
}

export interface EmployeeLinkData {
  options: EmployeeOption[];
  /** Konto-ID → WinWorker-Schlüssel des zugeordneten Mitarbeiters. */
  linkByUser: Record<string, string>;
  /** Konto-ID → Vorschlag (nur eindeutige Namensgleichheit mit einem freien Mitarbeiter). */
  suggestions: Record<string, string>;
}

/** Vergleichsform: ohne Groß-/Kleinschreibung, Umlaute aufgelöst, Wortreihenfolge egal. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .sort()
    .join(" ");
}

/** Freier Mitarbeiter mit gleichem Namen wie das Konto; nur wenn genau einer passt. */
export function suggestEmployee(
  displayName: string,
  free: { externalId: string; firstName: string; lastName: string }[],
): string | null {
  const key = nameKey(displayName);
  if (key === "") return null;
  const hits = free.filter((e) => nameKey(`${e.firstName} ${e.lastName}`) === key);
  return hits.length === 1 && hits[0] ? hits[0].externalId : null;
}

/** Mitarbeiter, bestehende Zuordnungen und Namensvorschläge für die Team-Seite (Admin, Büro). */
export async function listEmployeeLinks(
  db: AppDatabase,
  ctx: TenantContext,
  people: { id: string; displayName: string }[],
): Promise<EmployeeLinkData> {
  authorize(ctx, "users.manage");
  return db.withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        externalId: employees.externalId,
        firstName: employees.firstName,
        lastName: employees.lastName,
        personnelNumber: employees.personnelNumber,
      })
      .from(employees)
      .orderBy(asc(employees.lastName), asc(employees.firstName));
    const links = await tx
      .select({ userId: employeeLinks.userId, externalId: employeeLinks.employeeExternalId })
      .from(employeeLinks);
    const userOf = new Map(links.map((l) => [l.externalId, l.userId]));
    const linkByUser = Object.fromEntries(links.map((l) => [l.userId, l.externalId]));
    const free = rows.filter((r) => !userOf.has(r.externalId));
    const suggestions: Record<string, string> = {};
    for (const p of people) {
      if (linkByUser[p.id]) continue;
      const hit = suggestEmployee(p.displayName, free);
      if (hit) suggestions[p.id] = hit;
    }
    return {
      options: rows.map((r) => ({
        externalId: r.externalId,
        label: `${r.firstName} ${r.lastName}${r.personnelNumber ? ` (Nr. ${r.personnelNumber})` : ""}`,
        linkedUserId: userOf.get(r.externalId) ?? null,
      })),
      linkByUser,
      suggestions,
    };
  });
}

const fail = (message: string): Result => ({ ok: false, message });

async function replaceLink(
  tx: TenantTx,
  ctx: TenantContext,
  userId: string,
  employeeExternalId: string,
): Promise<Result> {
  const [employee] = await tx
    .select({ externalId: employees.externalId })
    .from(employees)
    .where(eq(employees.externalId, employeeExternalId));
  if (!employee) return fail("Diesen Mitarbeiter gibt es nicht (mehr).");
  const [taken] = await tx
    .select({ id: employeeLinks.id })
    .from(employeeLinks)
    .where(and(eq(employeeLinks.employeeExternalId, employeeExternalId), ne(employeeLinks.userId, userId)));
  if (taken) return fail("Dieser Mitarbeiter ist schon einer anderen Person zugeordnet.");
  const removed = await tx
    .delete(employeeLinks)
    .where(eq(employeeLinks.userId, userId))
    .returning({ id: employeeLinks.id });
  await tx.insert(employeeLinks).values({ tenantId: ctx.tenantId, userId, employeeExternalId });
  await writeAudit(tx, {
    action: removed.length > 0 ? "update" : "create",
    entityType: "employee_link",
    entityId: userId,
    details: { employeeExternalId },
  });
  return { ok: true };
}

/**
 * Person einem WinWorker-Mitarbeiter zuordnen oder (`null`) die Zuordnung lösen. Nur für Personen, die der
 * Handelnde verwalten darf (Büro nie Admins). Bei Zuordnung eines anderen Mitarbeiters wird die alte ersetzt.
 */
export async function setEmployeeLink(
  db: AppDatabase,
  ctx: TenantContext,
  userId: string,
  employeeExternalId: string | null,
): Promise<Result> {
  authorize(ctx, "users.manage");
  return db.withTenant(ctx, async (tx) => {
    if (!(await manageableTarget(tx, ctx, userId))) return fail("Für diese Person nicht möglich.");
    if (employeeExternalId === null) {
      const removed = await tx
        .delete(employeeLinks)
        .where(eq(employeeLinks.userId, userId))
        .returning({ id: employeeLinks.id });
      if (removed.length > 0) {
        await writeAudit(tx, { action: "delete", entityType: "employee_link", entityId: userId });
      }
      return { ok: true };
    }
    return replaceLink(tx, ctx, userId, employeeExternalId);
  });
}
