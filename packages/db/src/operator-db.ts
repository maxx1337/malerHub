/**
 * Datenbankzugriff der Betreiber-Oberfläche (ADR 0021).
 *
 * Jede Methode läuft in einer eigenen Transaktion mit der Rolle `operator_service`
 * (kein BYPASSRLS). `app.user_id` ist die Betreiber-ID, betriebsbezogene Methoden setzen
 * zusätzlich `app.tenant_id`. Vor jeder Arbeit wird geprüft, dass der Betreiber aktiv ist.
 * Jede Änderung schreibt einen Eintrag ins Audit-Log des Betriebs (nur IDs, `by: "operator"`).
 * App-Code bekommt keine rohe Transaktion, nur diese Methoden.
 */
import { isValidTenantSlug } from "@malerhub/shared/tenant-slug";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  auditLog,
  entraConfigs,
  importApiKeys,
  importRuns,
  invitations,
  operators,
  tenantDomains,
  tenants,
  users,
} from "./schema";
import type { AnyDatabase, TenantTx } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Betreiber gesperrt oder unbekannt: keine Arbeit. */
export class OperatorAccessError extends Error {
  constructor() {
    super("Kein Betreiber-Zugriff");
    this.name = "OperatorAccessError";
  }
}

export interface OperatorTenant {
  id: string;
  slug: string;
  name: string;
  status: "active" | "suspended";
  modules: string[];
  createdAt: Date;
}

export interface OperatorTenantDetails {
  importKeys: { id: string; name: string; keyPrefix: string; createdAt: Date; revokedAt: Date | null }[];
  entra: { directoryId: string; clientId: string; enabled: boolean; updatedAt: Date } | null;
  /** Eigene Adresse (ADR 0022); `verifiedAt` erst nach bestätigtem TXT-Eintrag. */
  domain: { hostname: string; verificationToken: string; verifiedAt: Date | null } | null;
  admins: {
    id: string;
    displayName: string;
    email: string | null;
    status: "active" | "disabled";
    /** Hat einen Einladungslink eingelöst (Passkey eingerichtet). Microsoft-Anmeldung sieht der Betreiber nicht. */
    inviteUsed: boolean;
  }[];
}

/** Ein Sync-Lauf (eine Entität) ohne Inhalte: nur Art, Umfang und Zeitpunkte (ADR 0033). */
export interface OperatorSyncRun {
  id: string;
  entity: (typeof importRuns.$inferSelect)["entity"];
  status: (typeof importRuns.$inferSelect)["status"];
  chunksTotal: number;
  chunksReceived: number;
  rowCount: number;
  createdAt: Date;
  completedAt: Date | null;
  appliedAt: Date | null;
}

type AuditAction = (typeof auditLog.$inferInsert)["action"];

const modulesOf = (settings: Record<string, unknown>): string[] =>
  Array.isArray(settings.modules) ? settings.modules.filter((m): m is string => typeof m === "string") : [];

async function run<T>(
  db: AnyDatabase,
  operatorId: string,
  tenantId: string | null,
  fn: (tx: TenantTx, self: { displayName: string }) => Promise<T>,
): Promise<T> {
  if (!UUID_RE.test(operatorId)) throw new OperatorAccessError();
  if (tenantId !== null && !UUID_RE.test(tenantId)) throw new Error("operator: ungültige tenantId");
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('role', 'operator_service', true),
                 set_config('app.tenant_id', ${tenantId ?? ""}, true),
                 set_config('app.user_id', ${operatorId}, true),
                 set_config('app.role', '', true)`,
    );
    const [self] = await tx
      .select({ status: operators.status, displayName: operators.displayName })
      .from(operators);
    if (self?.status !== "active") throw new OperatorAccessError();
    return fn(tx as TenantTx, self);
  });
}

/** Hostname gehört schon einem anderen Betrieb (bricht die Transaktion ab). */
class DomainTakenError extends Error {}

/** Audit-Eintrag im aktuellen Betrieb, ohne Personenbezug (Policy prüft die Betreiber-ID). */
async function audit(
  tx: TenantTx,
  operatorId: string,
  tenantId: string,
  action: AuditAction,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  await tx.insert(auditLog).values({
    tenantId,
    actorUserId: null,
    action,
    entityType,
    entityId,
    details: { ...details, by: "operator", operatorId },
  });
}

export interface OperatorDatabase {
  /** Name des Betreibers; wirft `OperatorAccessError`, wenn gesperrt/unbekannt. */
  self(operatorId: string): Promise<{ displayName: string }>;
  listTenants(operatorId: string): Promise<OperatorTenant[]>;
  tenantBySlug(operatorId: string, slug: string): Promise<OperatorTenant | null>;
  /** `null`, wenn das Kürzel schon vergeben ist. */
  createTenant(operatorId: string, input: { slug: string; name: string }): Promise<{ id: string } | null>;
  updateTenant(
    operatorId: string,
    tenantId: string,
    input: { name: string; status: "active" | "suspended"; modules: string[] },
  ): Promise<void>;
  tenantDetails(operatorId: string, tenantId: string): Promise<OperatorTenantDetails>;
  /** Letzte Sync-Läufe des Betriebs, neueste zuerst (höchstens `limit`, 1–200). */
  syncRuns(operatorId: string, tenantId: string, limit: number): Promise<OperatorSyncRun[]>;
  createImportKey(
    operatorId: string,
    tenantId: string,
    input: { name: string; keyHash: string; keyPrefix: string },
  ): Promise<void>;
  revokeImportKey(operatorId: string, tenantId: string, keyId: string): Promise<boolean>;
  /** Secret nur bereits verschlüsselt (AES-GCM, AAD = Betriebs-ID). */
  saveEntra(
    operatorId: string,
    tenantId: string,
    input: { directoryId: string; clientId: string; clientSecretEnc: string },
  ): Promise<void>;
  disableEntra(operatorId: string, tenantId: string): Promise<boolean>;
  /**
   * Setzt die eigene Adresse (eine andere ersetzt die bisherige, unbestätigt; dieselbe bleibt). Hostname vorher mit
   * `normalizeCustomDomain` prüfen. `false`, wenn ihn schon ein anderer Betrieb nutzt.
   */
  setDomain(
    operatorId: string,
    tenantId: string,
    input: { hostname: string; verificationToken: string },
  ): Promise<boolean>;
  /** Markiert die Adresse als bestätigt (TXT-Eintrag geprüft); `false`, wenn sie nicht (mehr) passt. */
  markDomainVerified(operatorId: string, tenantId: string, hostname: string): Promise<boolean>;
  removeDomain(operatorId: string, tenantId: string): Promise<boolean>;
  /** `null`, wenn die E-Mail im Betrieb schon vergeben ist. */
  createAdmin(
    operatorId: string,
    tenantId: string,
    input: { displayName: string; email: string | null },
  ): Promise<{ id: string } | null>;
  /** Ersetzt offene Einladungen des Admins; `false`, wenn die Person kein Admin des Betriebs ist. */
  replaceAdminInvitation(
    operatorId: string,
    tenantId: string,
    input: { userId: string; tokenHash: string; expiresAt: Date },
  ): Promise<boolean>;
}

export function toOperatorDatabase(db: AnyDatabase): OperatorDatabase {
  const tenantColumns = {
    id: tenants.id,
    slug: tenants.slug,
    name: tenants.name,
    status: tenants.status,
    settings: tenants.settings,
    createdAt: tenants.createdAt,
  };
  const toTenant = ({
    settings,
    ...t
  }: { settings: Record<string, unknown> } & Omit<OperatorTenant, "modules">) => ({
    ...t,
    modules: modulesOf(settings),
  });

  return {
    self: (operatorId) => run(db, operatorId, null, async (_tx, { displayName }) => ({ displayName })),

    async listTenants(operatorId) {
      const rows = await run(db, operatorId, null, (tx) =>
        tx.select(tenantColumns).from(tenants).orderBy(asc(tenants.name)),
      );
      return rows.map(toTenant);
    },

    async tenantBySlug(operatorId, slug) {
      if (!isValidTenantSlug(slug)) return null;
      const [row] = await run(db, operatorId, null, (tx) =>
        tx.select(tenantColumns).from(tenants).where(eq(tenants.slug, slug)),
      );
      return row ? toTenant(row) : null;
    },

    async createTenant(operatorId, input) {
      if (!isValidTenantSlug(input.slug)) throw new Error("operator: ungültiges Kürzel");
      return run(db, operatorId, null, async (tx) => {
        const [row] = await tx
          .insert(tenants)
          .values({ slug: input.slug, name: input.name })
          .onConflictDoNothing()
          .returning({ id: tenants.id });
        if (!row) return null; // Kürzel vergeben
        await tx.execute(sql`select set_config('app.tenant_id', ${row.id}, true)`);
        await audit(tx, operatorId, row.id, "create", "tenant", row.id);
        return row;
      });
    },

    async updateTenant(operatorId, tenantId, input) {
      await run(db, operatorId, tenantId, async (tx) => {
        const [current] = await tx
          .select({ settings: tenants.settings })
          .from(tenants)
          .where(eq(tenants.id, tenantId))
          .for("update");
        if (!current) throw new Error("Betrieb nicht gefunden");
        const modules = [...new Set(input.modules)];
        await tx
          .update(tenants)
          .set({
            name: input.name,
            status: input.status,
            settings: { ...current.settings, modules },
            updatedAt: sql`now()`,
          })
          .where(eq(tenants.id, tenantId));
        // Module und Status sind keine Personendaten: als Wert protokollieren, den Namen nicht.
        await audit(tx, operatorId, tenantId, "update", "tenant", tenantId, {
          status: input.status,
          modules,
        });
      });
    },

    tenantDetails(operatorId, tenantId) {
      return run(db, operatorId, tenantId, async (tx) => {
        const importKeys = await tx
          .select({
            id: importApiKeys.id,
            name: importApiKeys.name,
            keyPrefix: importApiKeys.keyPrefix,
            createdAt: importApiKeys.createdAt,
            revokedAt: importApiKeys.revokedAt,
          })
          .from(importApiKeys)
          .where(eq(importApiKeys.tenantId, tenantId))
          .orderBy(desc(importApiKeys.createdAt));
        const [entra] = await tx
          .select({
            directoryId: entraConfigs.directoryId,
            clientId: entraConfigs.clientId,
            enabled: entraConfigs.enabled,
            updatedAt: entraConfigs.updatedAt,
          })
          .from(entraConfigs)
          .where(eq(entraConfigs.tenantId, tenantId));
        const admins = await tx
          .select({
            id: users.id,
            displayName: users.displayName,
            email: users.email,
            status: users.status,
            inviteUsed: sql<boolean>`exists (select 1 from ${invitations} i where i.user_id = ${users.id} and i.used_at is not null)`,
          })
          .from(users)
          .where(and(eq(users.tenantId, tenantId), eq(users.roleKey, "admin")))
          .orderBy(asc(users.displayName));
        const [domain] = await tx
          .select({
            hostname: tenantDomains.hostname,
            verificationToken: tenantDomains.verificationToken,
            verifiedAt: tenantDomains.verifiedAt,
          })
          .from(tenantDomains)
          .where(eq(tenantDomains.tenantId, tenantId));
        return { importKeys, entra: entra ?? null, domain: domain ?? null, admins };
      });
    },

    async syncRuns(operatorId, tenantId, limit) {
      const rows = await run(db, operatorId, tenantId, (tx) =>
        tx
          .select({
            id: importRuns.id,
            entity: importRuns.entity,
            status: importRuns.status,
            chunksTotal: importRuns.chunksTotal,
            chunksReceived: sql<number>`cardinality(${importRuns.receivedChunks})`,
            rowCount: importRuns.rowCount,
            createdAt: importRuns.createdAt,
            completedAt: importRuns.completedAt,
            appliedAt: importRuns.appliedAt,
          })
          .from(importRuns)
          .where(eq(importRuns.tenantId, tenantId))
          .orderBy(desc(importRuns.createdAt), asc(importRuns.entity))
          .limit(Math.min(Math.max(Math.trunc(limit), 1), 200)),
      );
      return rows.map((r) => ({ ...r, chunksReceived: Number(r.chunksReceived) }));
    },

    async createImportKey(operatorId, tenantId, input) {
      await run(db, operatorId, tenantId, async (tx) => {
        const [row] = await tx
          .insert(importApiKeys)
          .values({ tenantId, ...input })
          .returning({ id: importApiKeys.id });
        if (!row) throw new Error("Schlüssel konnte nicht angelegt werden");
        await audit(tx, operatorId, tenantId, "create", "import_api_key", row.id);
      });
    },

    revokeImportKey(operatorId, tenantId, keyId) {
      if (!UUID_RE.test(keyId)) return Promise.resolve(false);
      return run(db, operatorId, tenantId, async (tx) => {
        const rows = await tx
          .update(importApiKeys)
          .set({ revokedAt: sql`now()` })
          .where(
            and(
              eq(importApiKeys.id, keyId),
              eq(importApiKeys.tenantId, tenantId),
              isNull(importApiKeys.revokedAt),
            ),
          )
          .returning({ id: importApiKeys.id });
        if (rows.length === 0) return false;
        await audit(tx, operatorId, tenantId, "update", "import_api_key", keyId, { revoked: true });
        return true;
      });
    },

    async saveEntra(operatorId, tenantId, input) {
      await run(db, operatorId, tenantId, async (tx) => {
        const row = { ...input, enabled: true, updatedAt: sql`now()` };
        await tx
          .insert(entraConfigs)
          .values({ tenantId, ...row })
          .onConflictDoUpdate({ target: entraConfigs.tenantId, set: row });
        await audit(tx, operatorId, tenantId, "update", "entra_config", tenantId, { enabled: true });
      });
    },

    disableEntra(operatorId, tenantId) {
      return run(db, operatorId, tenantId, async (tx) => {
        const rows = await tx
          .update(entraConfigs)
          .set({ enabled: false, updatedAt: sql`now()` })
          .where(eq(entraConfigs.tenantId, tenantId))
          .returning({ tenantId: entraConfigs.tenantId });
        if (rows.length === 0) return false;
        await audit(tx, operatorId, tenantId, "update", "entra_config", tenantId, { enabled: false });
        return true;
      });
    },

    async setDomain(operatorId, tenantId, input) {
      try {
        await run(db, operatorId, tenantId, async (tx) => {
          const [current] = await tx
            .select({ hostname: tenantDomains.hostname })
            .from(tenantDomains)
            .where(eq(tenantDomains.tenantId, tenantId));
          // Gleiche Adresse noch einmal gespeichert: Bestätigung und TXT-Wert bleiben.
          if (current?.hostname === input.hostname) return;
          await tx.delete(tenantDomains).where(eq(tenantDomains.tenantId, tenantId));
          const [row] = await tx
            .insert(tenantDomains)
            .values({ tenantId, ...input })
            .onConflictDoNothing()
            .returning({ tenantId: tenantDomains.tenantId });
          if (!row) throw new DomainTakenError();
          await audit(tx, operatorId, tenantId, "update", "tenant_domain", tenantId, { verified: false });
        });
        return true;
      } catch (error) {
        if (error instanceof DomainTakenError) return false;
        throw error;
      }
    },

    markDomainVerified(operatorId, tenantId, hostname) {
      return run(db, operatorId, tenantId, async (tx) => {
        const rows = await tx
          .update(tenantDomains)
          .set({ verifiedAt: sql`now()` })
          .where(and(eq(tenantDomains.tenantId, tenantId), eq(tenantDomains.hostname, hostname)))
          .returning({ tenantId: tenantDomains.tenantId });
        if (rows.length === 0) return false;
        await audit(tx, operatorId, tenantId, "update", "tenant_domain", tenantId, { verified: true });
        return true;
      });
    },

    removeDomain(operatorId, tenantId) {
      return run(db, operatorId, tenantId, async (tx) => {
        const rows = await tx
          .delete(tenantDomains)
          .where(eq(tenantDomains.tenantId, tenantId))
          .returning({ tenantId: tenantDomains.tenantId });
        if (rows.length === 0) return false;
        await audit(tx, operatorId, tenantId, "delete", "tenant_domain", tenantId);
        return true;
      });
    },

    createAdmin(operatorId, tenantId, input) {
      return run(db, operatorId, tenantId, async (tx) => {
        const [row] = await tx
          .insert(users)
          .values({ tenantId, roleKey: "admin", displayName: input.displayName, email: input.email })
          .onConflictDoNothing()
          .returning({ id: users.id });
        if (!row) return null; // E-Mail im Betrieb vergeben
        await audit(tx, operatorId, tenantId, "create", "user", row.id, { roleKey: "admin" });
        return row;
      });
    },

    replaceAdminInvitation(operatorId, tenantId, input) {
      if (!UUID_RE.test(input.userId)) return Promise.resolve(false);
      return run(db, operatorId, tenantId, async (tx) => {
        // Policy zeigt nur Admins des Betriebs.
        const [admin] = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.id, input.userId),
              eq(users.tenantId, tenantId),
              eq(users.roleKey, "admin"),
              eq(users.status, "active"),
            ),
          );
        if (!admin) return false;
        await tx
          .delete(invitations)
          .where(
            and(
              eq(invitations.tenantId, tenantId),
              eq(invitations.userId, input.userId),
              isNull(invitations.usedAt),
            ),
          );
        const [row] = await tx
          .insert(invitations)
          .values({ tenantId, ...input })
          .returning({ id: invitations.id });
        if (!row) throw new Error("Einladung konnte nicht angelegt werden");
        await audit(tx, operatorId, tenantId, "create", "invitation", row.id, { userId: input.userId });
        return true;
      });
    },
  };
}
