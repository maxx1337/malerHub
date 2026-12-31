import {
  customers,
  employees,
  importRuns,
  importStagingRows,
  siteAssignments,
  siteContacts,
  siteItems,
  siteMaterials,
  sites,
  type TenantTx,
} from "@malerhub/db";
import {
  importAssignmentSchema,
  importCustomerSchema,
  importEmployeeSchema,
  importSiteContactSchema,
  importSiteItemSchema,
  importSiteMaterialSchema,
  importSiteSchema,
} from "@malerhub/shared/winworker-import";
import { and, desc, eq, gte, isNull, lte, notInArray, sql } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
import { addDays, berlinToday } from "@/modules/site-plan";
import type { JobsDatabase } from "./db";

/** Nur Anzahlen (fürs Log), keine Inhalte. */
export type ApplySummary = {
  tenants: number;
  /** Übernommene Schnappschüsse (Läufe). */
  runs: number;
  /** Neu angelegte oder geänderte Einträge. */
  changed: number;
  /** Inaktiv gesetzte Baustellen (fehlen im neuen Stand). */
  deactivated: number;
  /** Gelöschte Kunden (fehlen im neuen Stand, d. h. keine aktive Baustelle mehr). */
  deleted: number;
  /** Staging-Zeilen, die nicht zum Vertrag passen (übersprungen). */
  invalid: number;
  /** Fehlgeschlagene Übernahmen (Betrieb × Entität); nur die Fehlerart, keine Inhalte. */
  failed: string[];
  /** Betriebe mit mindestens einer fehlgeschlagenen Übernahme (nur die Anzahl, für den Alarm). */
  failedTenants: number;
};

const CHUNK = 500;
const chunks = <T>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, i) => items.slice(i * CHUNK, (i + 1) * CHUNK));

/**
 * Neuester vollständiger, noch nicht übernommener Lauf einer Entität (zurückgehaltene zählen nicht).
 * Die Zeile wird bis zum Ende der Transaktion gesperrt: Ein neuer Lauf oder eine Freigabe, die diesen
 * Lauf (samt Staging-Zeilen) löschen will, wartet. Sonst sähe die Prüfung „fehlt im Stand“ plötzlich
 * keine Zeilen mehr und würde alles inaktiv setzen bzw. löschen.
 */
async function pendingRun(tx: TenantTx, entity: ApplyEntity) {
  const [latest] = await tx
    .select({ id: importRuns.id, appliedAt: importRuns.appliedAt })
    .from(importRuns)
    .where(and(eq(importRuns.entity, entity), eq(importRuns.status, "complete")))
    .orderBy(desc(importRuns.completedAt))
    .limit(1)
    .for("update");
  return latest && latest.appliedAt === null ? latest.id : null;
}

async function stagedRows(tx: TenantTx, runId: string) {
  return tx
    .select({ data: importStagingRows.data })
    .from(importStagingRows)
    .where(eq(importStagingRows.importRunId, runId));
}

/** Externe IDs des Laufs (Unterabfrage; auch ungültige Zeilen zählen als „noch vorhanden“). */
const stagedIds = (tx: TenantTx, runId: string) =>
  tx
    .select({ id: importStagingRows.externalId })
    .from(importStagingRows)
    .where(eq(importStagingRows.importRunId, runId));

/** Vermerkt die Übernahme. Ist der Lauf inzwischen weg oder schon übernommen, wird alles zurückgerollt. */
async function markApplied(tx: TenantTx, runId: string) {
  const marked = await tx
    .update(importRuns)
    .set({ appliedAt: sql`now()` })
    .where(and(eq(importRuns.id, runId), isNull(importRuns.appliedAt)))
    .returning({ id: importRuns.id });
  if (marked.length !== 1) throw new Error("Import-Lauf während der Übernahme verändert");
}

/** Entitäten, die der Job in Fachtabellen übernimmt (in dieser Reihenfolge). */
export type ApplyEntity =
  "customers" | "sites" | "employees" | "assignments" | "siteContacts" | "siteItems" | "siteMaterials";

export type ApplyHooks = {
  /** Nur für Tests: wird nach dem Einspielen und vor „Fehlendes entfernen“ aufgerufen. */
  beforeRemoveMissing?: (entity: ApplyEntity) => Promise<void>;
  /**
   * Nach dem Commit: Mitarbeitende (WinWorker-IDs), deren Einteilung für heute oder morgen sich geändert hat.
   * Nicht beim ersten Stand eines Betriebs, da wäre alles neu.
   */
  onPlanChanged?: (tenantId: string, employeeExternalIds: string[]) => Promise<void>;
};

/** Baustellen je Mitarbeiter für heute und morgen als vergleichbarer Text; `null` ohne jede Einteilung. */
async function nearPlan(tx: TenantTx, now: Date): Promise<Map<string, string> | null> {
  const [any] = await tx.select({ id: siteAssignments.id }).from(siteAssignments).limit(1);
  if (!any) return null;
  const today = berlinToday(now);
  const days = [today, addDays(today, 1)];
  const rows = await tx
    .select({
      employee: siteAssignments.employeeExternalId,
      site: siteAssignments.siteExternalId,
      start: siteAssignments.startDate,
      end: siteAssignments.endDate,
    })
    .from(siteAssignments)
    .where(and(lte(siteAssignments.startDate, days[1] ?? today), gte(siteAssignments.endDate, today)));
  const plan = new Map<string, Set<string>>();
  for (const r of rows) {
    const entries = plan.get(r.employee) ?? new Set<string>();
    for (const day of days) if (r.start <= day && r.end >= day) entries.add(`${day} ${r.site}`);
    plan.set(r.employee, entries);
  }
  return new Map([...plan].map(([employee, entries]) => [employee, JSON.stringify([...entries].sort())]));
}

async function applyCustomers(
  tx: TenantTx,
  tenantId: string,
  runId: string,
  summary: ApplySummary,
  hooks: ApplyHooks,
) {
  const rows = [];
  for (const { data } of await stagedRows(tx, runId)) {
    const parsed = importCustomerSchema.safeParse(data);
    if (parsed.success) rows.push(parsed.data);
    else summary.invalid += 1;
  }
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(customers)
      .values(part.map((r) => ({ tenantId, externalId: r.externalId, name: r.name })))
      .onConflictDoUpdate({
        target: [customers.tenantId, customers.externalId],
        set: { name: sql`excluded.name`, updatedAt: sql`now()` },
        setWhere: sql`${customers.name} is distinct from excluded.name`,
      })
      .returning({ id: customers.id });
    summary.changed += changed.length;
  }
  await hooks.beforeRemoveMissing?.("customers");
  // WinWorker schickt nur Kunden mit aktiver Baustelle: wer fehlt, wird gelöscht (Datensparsamkeit).
  const deleted = await tx
    .delete(customers)
    .where(notInArray(customers.externalId, stagedIds(tx, runId)))
    .returning({ id: customers.id });
  summary.deleted += deleted.length;
}

async function applySites(
  tx: TenantTx,
  tenantId: string,
  runId: string,
  summary: ApplySummary,
  hooks: ApplyHooks,
) {
  const rows = [];
  for (const { data } of await stagedRows(tx, runId)) {
    const parsed = importSiteSchema.safeParse(data);
    if (parsed.success) rows.push(parsed.data);
    else summary.invalid += 1;
  }
  const fields = [
    "number",
    "name",
    "street",
    "postal_code",
    "city",
    "customer_external_id",
    "active",
    "start_date",
    "end_date",
  ];
  const current = sql.raw(fields.map((f) => `"sites"."${f}"`).join(", "));
  const incoming = sql.raw(fields.map((f) => `excluded."${f}"`).join(", "));
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(sites)
      .values(
        part.map((r) => ({
          tenantId,
          externalId: r.externalId,
          number: r.number,
          name: r.name,
          street: r.street,
          postalCode: r.postalCode,
          city: r.city,
          customerExternalId: r.customerExternalId,
          active: r.active,
          startDate: r.startDate,
          endDate: r.endDate,
        })),
      )
      .onConflictDoUpdate({
        target: [sites.tenantId, sites.externalId],
        set: {
          number: sql`excluded.number`,
          name: sql`excluded.name`,
          street: sql`excluded.street`,
          postalCode: sql`excluded.postal_code`,
          city: sql`excluded.city`,
          customerExternalId: sql`excluded.customer_external_id`,
          active: sql`excluded.active`,
          startDate: sql`excluded.start_date`,
          endDate: sql`excluded.end_date`,
          updatedAt: sql`now()`,
        },
        setWhere: sql`(${current}) is distinct from (${incoming})`,
      })
      .returning({ id: sites.id });
    summary.changed += changed.length;
  }
  await hooks.beforeRemoveMissing?.("sites");
  const deactivated = await tx
    .update(sites)
    .set({ active: false, updatedAt: sql`now()` })
    .where(and(eq(sites.active, true), notInArray(sites.externalId, stagedIds(tx, runId))))
    .returning({ id: sites.id });
  summary.deactivated += deactivated.length;
}

/** Gültige Zeilen eines Laufs; ungültige zählen in `summary.invalid`. */
async function validRows<T>(
  tx: TenantTx,
  runId: string,
  summary: ApplySummary,
  schema: { safeParse(data: unknown): { success: true; data: T } | { success: false } },
): Promise<T[]> {
  const rows: T[] = [];
  for (const { data } of await stagedRows(tx, runId)) {
    const parsed = schema.safeParse(data);
    if (parsed.success) rows.push(parsed.data);
    else summary.invalid += 1;
  }
  return rows;
}

/** `(spalten) is distinct from (excluded.spalten)`: nur schreiben, was sich wirklich ändert. */
const differs = (table: string, fields: string[]) =>
  sql`(${sql.raw(fields.map((f) => `"${table}"."${f}"`).join(", "))}) is distinct from (${sql.raw(fields.map((f) => `excluded."${f}"`).join(", "))})`;

/** Mengen als Dezimaltext für `numeric` (kein Gleitkomma-Rauschen). */
const decimal = (value: number | null) => (value === null ? null : String(value));

/**
 * Mitarbeitende (Vertrag v1): Schnappschuss ersetzen. Wer fehlt (ausgeschieden), wird gelöscht
 * (Datensparsamkeit). Die Zuordnung zu App-Konten (`employee_links`) bleibt davon unberührt.
 */
async function applyEmployees(
  tx: TenantTx,
  tenantId: string,
  runId: string,
  summary: ApplySummary,
  hooks: ApplyHooks,
) {
  const rows = await validRows(tx, runId, summary, importEmployeeSchema);
  const fields = ["personnel_number", "first_name", "last_name", "active"];
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(employees)
      .values(
        part.map((r) => ({
          tenantId,
          externalId: r.externalId,
          personnelNumber: r.personnelNumber,
          firstName: r.firstName,
          lastName: r.lastName,
          active: r.active,
        })),
      )
      .onConflictDoUpdate({
        target: [employees.tenantId, employees.externalId],
        set: {
          personnelNumber: sql`excluded.personnel_number`,
          firstName: sql`excluded.first_name`,
          lastName: sql`excluded.last_name`,
          active: sql`excluded.active`,
          updatedAt: sql`now()`,
        },
        setWhere: differs("employees", fields),
      })
      .returning({ id: employees.id });
    summary.changed += changed.length;
  }
  await hooks.beforeRemoveMissing?.("employees");
  const deleted = await tx
    .delete(employees)
    .where(notInArray(employees.externalId, stagedIds(tx, runId)))
    .returning({ id: employees.id });
  summary.deleted += deleted.length;
}

/** Einteilung (Vertrag v1.1): Schnappschuss ersetzen, Fehlendes löschen. */
async function applyAssignments(
  tx: TenantTx,
  tenantId: string,
  runId: string,
  summary: ApplySummary,
  hooks: ApplyHooks,
) {
  const rows = await validRows(tx, runId, summary, importAssignmentSchema);
  const fields = ["site_external_id", "employee_external_id", "start_date", "end_date"];
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(siteAssignments)
      .values(part.map((r) => ({ tenantId, ...r })))
      .onConflictDoUpdate({
        target: [siteAssignments.tenantId, siteAssignments.externalId],
        set: {
          siteExternalId: sql`excluded.site_external_id`,
          employeeExternalId: sql`excluded.employee_external_id`,
          startDate: sql`excluded.start_date`,
          endDate: sql`excluded.end_date`,
          updatedAt: sql`now()`,
        },
        setWhere: differs("site_assignments", fields),
      })
      .returning({ id: siteAssignments.id });
    summary.changed += changed.length;
  }
  await hooks.beforeRemoveMissing?.("assignments");
  const deleted = await tx
    .delete(siteAssignments)
    .where(notInArray(siteAssignments.externalId, stagedIds(tx, runId)))
    .returning({ id: siteAssignments.id });
  summary.deleted += deleted.length;
}

/** Ansprechpartner (Vertrag v1.1): Schnappschuss ersetzen, Fehlendes löschen. */
async function applySiteContacts(
  tx: TenantTx,
  tenantId: string,
  runId: string,
  summary: ApplySummary,
  hooks: ApplyHooks,
) {
  const rows = await validRows(tx, runId, summary, importSiteContactSchema);
  const fields = ["site_external_id", "name", "phone"];
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(siteContacts)
      .values(part.map((r) => ({ tenantId, ...r })))
      .onConflictDoUpdate({
        target: [siteContacts.tenantId, siteContacts.externalId],
        set: {
          siteExternalId: sql`excluded.site_external_id`,
          name: sql`excluded.name`,
          phone: sql`excluded.phone`,
          updatedAt: sql`now()`,
        },
        setWhere: differs("site_contacts", fields),
      })
      .returning({ id: siteContacts.id });
    summary.changed += changed.length;
  }
  await hooks.beforeRemoveMissing?.("siteContacts");
  const deleted = await tx
    .delete(siteContacts)
    .where(notInArray(siteContacts.externalId, stagedIds(tx, runId)))
    .returning({ id: siteContacts.id });
  summary.deleted += deleted.length;
}

/** Leistungen (Vertrag v1.1): Schnappschuss ersetzen, Fehlendes löschen. */
async function applySiteItems(
  tx: TenantTx,
  tenantId: string,
  runId: string,
  summary: ApplySummary,
  hooks: ApplyHooks,
) {
  const rows = await validRows(tx, runId, summary, importSiteItemSchema);
  const fields = ["site_external_id", "position", "title", "short_text", "quantity", "unit", "sort_order"];
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(siteItems)
      .values(part.map((r) => ({ tenantId, ...r, quantity: decimal(r.quantity) })))
      .onConflictDoUpdate({
        target: [siteItems.tenantId, siteItems.externalId],
        set: {
          siteExternalId: sql`excluded.site_external_id`,
          position: sql`excluded.position`,
          title: sql`excluded.title`,
          shortText: sql`excluded.short_text`,
          quantity: sql`excluded.quantity`,
          unit: sql`excluded.unit`,
          sortOrder: sql`excluded.sort_order`,
          updatedAt: sql`now()`,
        },
        setWhere: differs("site_items", fields),
      })
      .returning({ id: siteItems.id });
    summary.changed += changed.length;
  }
  await hooks.beforeRemoveMissing?.("siteItems");
  const deleted = await tx
    .delete(siteItems)
    .where(notInArray(siteItems.externalId, stagedIds(tx, runId)))
    .returning({ id: siteItems.id });
  summary.deleted += deleted.length;
}

/** Material (Vertrag v1.1): Schnappschuss ersetzen, Fehlendes löschen. */
async function applySiteMaterials(
  tx: TenantTx,
  tenantId: string,
  runId: string,
  summary: ApplySummary,
  hooks: ApplyHooks,
) {
  const rows = await validRows(tx, runId, summary, importSiteMaterialSchema);
  const fields = ["site_external_id", "material_external_id", "name", "quantity", "unit"];
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(siteMaterials)
      .values(part.map((r) => ({ tenantId, ...r, quantity: decimal(r.quantity) })))
      .onConflictDoUpdate({
        target: [siteMaterials.tenantId, siteMaterials.externalId],
        set: {
          siteExternalId: sql`excluded.site_external_id`,
          materialExternalId: sql`excluded.material_external_id`,
          name: sql`excluded.name`,
          quantity: sql`excluded.quantity`,
          unit: sql`excluded.unit`,
          updatedAt: sql`now()`,
        },
        setWhere: differs("site_materials", fields),
      })
      .returning({ id: siteMaterials.id });
    summary.changed += changed.length;
  }
  await hooks.beforeRemoveMissing?.("siteMaterials");
  const deleted = await tx
    .delete(siteMaterials)
    .where(notInArray(siteMaterials.externalId, stagedIds(tx, runId)))
    .returning({ id: siteMaterials.id });
  summary.deleted += deleted.length;
}

/**
 * Übernahme-Job (ADR 0024): überträgt je Betrieb den neuesten vollständigen WinWorker-Schnappschuss
 * von Kunden, Baustellen, Mitarbeitenden und (seit Vertrag v1.1) Einteilung, Ansprechpartnern, Leistungen und
 * Material in die Fachtabellen. Fehlende Baustellen werden inaktiv gesetzt, fehlende Kunden und alles andere
 * gelöscht. Fehlt eine Entität im Lauf (alter Sync-Dienst), bleibt ihr Stand unverändert (kein Lauf, nichts zu tun). Zurückgehaltene Läufe (`held`) bleiben liegen, bis ein Admin sie freigibt. Idempotent:
 * übernommene Läufe tragen `applied_at`; geändert wird nur, was sich wirklich unterscheidet.
 * Ein Fehler in einem Betrieb hält die anderen nicht auf (wird gezählt, nächster Lauf versucht es erneut).
 */
export async function runWinworkerApply(jobs: JobsDatabase, hooks: ApplyHooks = {}): Promise<ApplySummary> {
  const tenantIds = await jobs.activeTenants();
  const summary: ApplySummary = {
    tenants: tenantIds.length,
    runs: 0,
    changed: 0,
    deactivated: 0,
    deleted: 0,
    invalid: 0,
    failed: [],
    failedTenants: 0,
  };
  for (const tenantId of tenantIds) {
    let tenantFailed = false;
    // Kunden vor Baustellen; je Entität eine Transaktion (Stand entweder ganz oder gar nicht).
    for (const [entity, apply] of [
      ["customers", applyCustomers],
      ["sites", applySites],
      ["employees", applyEmployees],
      ["assignments", applyAssignments],
      ["siteContacts", applySiteContacts],
      ["siteItems", applySiteItems],
      ["siteMaterials", applySiteMaterials],
    ] as const) {
      // Zähler erst nach dem Commit übernehmen (bei Rollback zählt nichts).
      const part: ApplySummary = {
        tenants: 0,
        runs: 0,
        changed: 0,
        deactivated: 0,
        deleted: 0,
        invalid: 0,
        failed: [],
        failedTenants: 0,
      };
      let planChanged: string[] = [];
      try {
        await jobs.withTenant(tenantId, async (tx) => {
          const runId = await pendingRun(tx, entity);
          if (!runId) return;
          const now = new Date();
          const before = entity === "assignments" ? await nearPlan(tx, now) : null;
          await apply(tx, tenantId, runId, part, hooks);
          if (before) {
            const after = (await nearPlan(tx, now)) ?? new Map<string, string>();
            planChanged = [...new Set([...before.keys(), ...after.keys()])].filter(
              (id) => before.get(id) !== after.get(id),
            );
          }
          await markApplied(tx, runId);
          part.runs = 1;
        });
        summary.runs += part.runs;
        summary.changed += part.changed;
        summary.deactivated += part.deactivated;
        summary.deleted += part.deleted;
        summary.invalid += part.invalid;
        if (planChanged.length > 0) await hooks.onPlanChanged?.(tenantId, planChanged);
      } catch (error) {
        summary.failed.push(errorName(error));
        tenantFailed = true;
      }
    }
    if (tenantFailed) summary.failedTenants += 1;
  }
  return summary;
}
