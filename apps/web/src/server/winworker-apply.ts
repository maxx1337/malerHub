import { customers, importRuns, importStagingRows, sites, type TenantTx } from "@malerhub/db";
import { importCustomerSchema, importSiteSchema } from "@malerhub/shared/winworker-import";
import { and, desc, eq, isNull, notInArray, sql } from "drizzle-orm";
import type { JobsDatabase } from "./db";

/** Nur Anzahlen (fürs Log), keine Inhalte. */
export type ApplySummary = {
  tenants: number;
  /** Übernommene Schnappschüsse (Läufe). */
  runs: number;
  /** Neu angelegte oder geänderte Einträge. */
  changed: number;
  /** Inaktiv gesetzte Einträge (fehlen im neuen Stand). */
  deactivated: number;
  /** Staging-Zeilen, die nicht zum Vertrag passen (übersprungen). */
  invalid: number;
};

const CHUNK = 500;
const chunks = <T>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, i) => items.slice(i * CHUNK, (i + 1) * CHUNK));

/** Neuester vollständiger, noch nicht übernommener Lauf einer Entität (zurückgehaltene zählen nicht). */
async function pendingRun(tx: TenantTx, entity: "customers" | "sites") {
  const [latest] = await tx
    .select({ id: importRuns.id, appliedAt: importRuns.appliedAt })
    .from(importRuns)
    .where(and(eq(importRuns.entity, entity), eq(importRuns.status, "complete")))
    .orderBy(desc(importRuns.completedAt))
    .limit(1);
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

async function markApplied(tx: TenantTx, runId: string) {
  await tx
    .update(importRuns)
    .set({ appliedAt: sql`now()` })
    .where(and(eq(importRuns.id, runId), isNull(importRuns.appliedAt)));
}

async function applyCustomers(tx: TenantTx, tenantId: string, runId: string, summary: ApplySummary) {
  const rows = [];
  for (const { data } of await stagedRows(tx, runId)) {
    const parsed = importCustomerSchema.safeParse(data);
    if (parsed.success) rows.push(parsed.data);
    else summary.invalid += 1;
  }
  for (const part of chunks(rows)) {
    const changed = await tx
      .insert(customers)
      .values(part.map((r) => ({ tenantId, externalId: r.externalId, name: r.name, active: true })))
      .onConflictDoUpdate({
        target: [customers.tenantId, customers.externalId],
        set: { name: sql`excluded.name`, active: true, updatedAt: sql`now()` },
        setWhere: sql`(${customers.name}, ${customers.active}) is distinct from (excluded.name, true)`,
      })
      .returning({ id: customers.id });
    summary.changed += changed.length;
  }
  const deactivated = await tx
    .update(customers)
    .set({ active: false, updatedAt: sql`now()` })
    .where(and(eq(customers.active, true), notInArray(customers.externalId, stagedIds(tx, runId))))
    .returning({ id: customers.id });
  summary.deactivated += deactivated.length;
}

async function applySites(tx: TenantTx, tenantId: string, runId: string, summary: ApplySummary) {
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
  const deactivated = await tx
    .update(sites)
    .set({ active: false, updatedAt: sql`now()` })
    .where(and(eq(sites.active, true), notInArray(sites.externalId, stagedIds(tx, runId))))
    .returning({ id: sites.id });
  summary.deactivated += deactivated.length;
}

/**
 * Übernahme-Job (ADR 0024): überträgt je Betrieb den neuesten vollständigen WinWorker-Schnappschuss
 * von Kunden und Baustellen in die Fachtabellen. Fehlende Einträge werden inaktiv gesetzt, nie gelöscht.
 * Zurückgehaltene Läufe (`held`) bleiben liegen, bis ein Admin sie freigibt. Idempotent: übernommene
 * Läufe tragen `applied_at`; geändert wird nur, was sich wirklich unterscheidet.
 */
export async function runWinworkerApply(jobs: JobsDatabase): Promise<ApplySummary> {
  const tenantIds = await jobs.activeTenants();
  const summary: ApplySummary = {
    tenants: tenantIds.length,
    runs: 0,
    changed: 0,
    deactivated: 0,
    invalid: 0,
  };
  for (const tenantId of tenantIds) {
    // Kunden vor Baustellen; je Entität eine Transaktion (Stand entweder ganz oder gar nicht).
    for (const [entity, apply] of [
      ["customers", applyCustomers],
      ["sites", applySites],
    ] as const) {
      await jobs.withTenant(tenantId, async (tx) => {
        const runId = await pendingRun(tx, entity);
        if (!runId) return;
        await apply(tx, tenantId, runId, summary);
        await markApplied(tx, runId);
        summary.runs += 1;
      });
    }
  }
  return summary;
}
