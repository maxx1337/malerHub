import { customers, importRuns, importStagingRows, sites, type TenantTx } from "@malerhub/db";
import { importCustomerSchema, importSiteSchema } from "@malerhub/shared/winworker-import";
import { and, desc, eq, isNull, notInArray, sql } from "drizzle-orm";
import { errorName } from "@/lib/error-name";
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
async function pendingRun(tx: TenantTx, entity: "customers" | "sites") {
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

/** Nur für Tests: wird nach dem Einspielen und vor „Fehlendes entfernen“ aufgerufen. */
export type ApplyHooks = { beforeRemoveMissing?: (entity: "customers" | "sites") => Promise<void> };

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

/**
 * Übernahme-Job (ADR 0024): überträgt je Betrieb den neuesten vollständigen WinWorker-Schnappschuss
 * von Kunden und Baustellen in die Fachtabellen. Fehlende Baustellen werden inaktiv gesetzt, fehlende
 * Kunden gelöscht. Zurückgehaltene Läufe (`held`) bleiben liegen, bis ein Admin sie freigibt. Idempotent:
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
      try {
        await jobs.withTenant(tenantId, async (tx) => {
          const runId = await pendingRun(tx, entity);
          if (!runId) return;
          await apply(tx, tenantId, runId, part, hooks);
          await markApplied(tx, runId);
          part.runs = 1;
        });
        summary.runs += part.runs;
        summary.changed += part.changed;
        summary.deactivated += part.deactivated;
        summary.deleted += part.deleted;
        summary.invalid += part.invalid;
      } catch (error) {
        summary.failed.push(errorName(error));
        tenantFailed = true;
      }
    }
    if (tenantFailed) summary.failedTenants += 1;
  }
  return summary;
}
