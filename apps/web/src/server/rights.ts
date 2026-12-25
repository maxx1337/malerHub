import { authorize, withImplied } from "@malerhub/auth";
import {
  type AppDatabase,
  GRANTABLE_PERMISSIONS,
  GRANTABLE_ROLES,
  type GrantablePermission,
  type GrantableRole,
  rolePermissions,
  type TenantContext,
  userPermissions,
  users,
  writeAudit,
} from "@malerhub/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Outcome } from "@/lib/result";

/**
 * Konfigurierbare Rechte (ADR 0031): Admins schalten für Geschäftsführung und Baustelle zusätzliche
 * Rechte frei, für die ganze Rolle oder eine Person. Nur hinzufügen, nie entziehen; die Obergrenze
 * steht in `GRANTABLE_PERMISSIONS` und wird von der Datenbank (CHECK, RLS) erneut geprüft.
 */

export type Result = Outcome;

/** Bezeichnung und Erklärung in einfacher Sprache (Seite „Rechte“). */
export const GRANT_LABELS: Record<GrantablePermission, { label: string; hint: string }> = {
  "reports.view": { label: "Alle Meldungen sehen", hint: "Nicht nur die eigenen." },
  "reports.manage": { label: "Meldungen erledigen", hint: "Schließt „Alle Meldungen sehen“ ein." },
  "announcements.manage": { label: "Aushänge schreiben", hint: "Anlegen, ändern und löschen." },
  "license.view": {
    label: "Führerscheinkontrolle: Übersicht",
    hint: "Stand aller Fahrer und PDF-Nachweis, ohne Fotos.",
  },
  "license.manage": {
    label: "Führerscheinkontrolle: Fahrer und Einstellungen",
    hint: "Schließt die Übersicht ein.",
  },
  "license.review": {
    label: "Führerscheinkontrolle: Fotos prüfen",
    hint: "Bestätigen oder ablehnen, nie die eigene Kontrolle. Schließt die Übersicht ein.",
  },
  "training.view": {
    label: "Unterweisungen: Übersicht",
    hint: "Stand aller Personen und Nachweise als PDF, ohne Quizergebnisse.",
  },
  "training.manage": {
    label: "Unterweisungen: Themen und Zuweisung",
    hint: "Inhalte schreiben, Personen zuweisen. Schließt die Übersicht ein.",
  },
  "training.instruct": {
    label: "Unterweisungen: Gespräche und Rückfragen",
    hint: "Gespräche bestätigen, nie das eigene. Schließt die Übersicht ein.",
  },
};

export const GRANT_ROLE_LABELS: Record<GrantableRole, string> = {
  management: "Geschäftsführung",
  worker: "Baustelle",
};

export interface RightsPerson {
  id: string;
  displayName: string;
  role: GrantableRole;
  grants: GrantablePermission[];
}

export interface RightsOverview {
  roles: Record<GrantableRole, GrantablePermission[]>;
  /** Aktive Personen mit Geschäftsführung oder Baustelle, mit ihren eigenen Freischaltungen. */
  people: RightsPerson[];
}

const isGrantablePermission = (v: string): v is GrantablePermission =>
  (GRANTABLE_PERMISSIONS as readonly string[]).includes(v);
const isGrantableRole = (v: string): v is GrantableRole => (GRANTABLE_ROLES as readonly string[]).includes(v);

/** Eingabe säubern: nur bekannte Rechte, eingeschlossene ergänzt, feste Reihenfolge. */
export function normalizeGrants(values: readonly string[]): GrantablePermission[] {
  return withImplied(values.filter(isGrantablePermission));
}

export async function loadRights(db: AppDatabase, ctx: TenantContext): Promise<RightsOverview> {
  authorize(ctx, "permissions.manage");
  return db.withTenant(ctx, async (tx) => {
    const roleRows = await tx
      .select({ roleKey: rolePermissions.roleKey, permission: rolePermissions.permission })
      .from(rolePermissions);
    const roles: Record<GrantableRole, GrantablePermission[]> = { management: [], worker: [] };
    for (const r of roleRows) {
      if (isGrantableRole(r.roleKey) && isGrantablePermission(r.permission))
        roles[r.roleKey].push(r.permission);
    }
    const people = await tx
      .select({ id: users.id, displayName: users.displayName, role: users.roleKey })
      .from(users)
      .where(and(inArray(users.roleKey, [...GRANTABLE_ROLES]), eq(users.status, "active")))
      .orderBy(asc(users.displayName));
    const userRows = await tx
      .select({ userId: userPermissions.userId, permission: userPermissions.permission })
      .from(userPermissions);
    const byUser = new Map<string, GrantablePermission[]>();
    for (const r of userRows) {
      if (!isGrantablePermission(r.permission)) continue;
      byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r.permission]);
    }
    return {
      roles: {
        management: normalizeGrants(roles.management),
        worker: normalizeGrants(roles.worker),
      },
      people: people
        .filter((p): p is typeof p & { role: GrantableRole } => isGrantableRole(p.role))
        .map((p) => ({ ...p, grants: normalizeGrants(byUser.get(p.id) ?? []) })),
    };
  });
}

/** Freischaltungen einer Rolle ersetzen (leer = nur Standard). */
export async function saveRoleGrants(
  db: AppDatabase,
  ctx: TenantContext,
  role: string,
  values: readonly string[],
): Promise<Result> {
  authorize(ctx, "permissions.manage");
  if (!isGrantableRole(role)) return { ok: false, message: "Für diese Rolle nicht möglich." };
  const next = normalizeGrants(values);
  return db.withTenant(ctx, async (tx) => {
    await tx.delete(rolePermissions).where(eq(rolePermissions.roleKey, role));
    if (next.length > 0) {
      await tx.insert(rolePermissions).values(
        next.map((permission) => ({
          tenantId: ctx.tenantId,
          roleKey: role,
          permission,
          grantedBy: ctx.userId,
        })),
      );
    }
    await writeAudit(tx, {
      action: "update",
      entityType: "role_permission",
      entityId: role,
      details: { permissions: next },
    });
    return { ok: true };
  });
}

/** Zuständigkeiten einer Person ersetzen (leer = nur Rechte ihrer Rolle). */
export async function saveUserGrants(
  db: AppDatabase,
  ctx: TenantContext,
  userId: string,
  values: readonly string[],
): Promise<Result> {
  authorize(ctx, "permissions.manage");
  const next = normalizeGrants(values);
  return db.withTenant(ctx, async (tx) => {
    const [target] = await tx
      .select({ role: users.roleKey, status: users.status })
      .from(users)
      .where(eq(users.id, userId));
    if (!target || !isGrantableRole(target.role) || target.status !== "active") {
      return { ok: false, message: "Für diese Person nicht möglich." };
    }
    await tx.delete(userPermissions).where(eq(userPermissions.userId, userId));
    if (next.length > 0) {
      await tx
        .insert(userPermissions)
        .values(
          next.map((permission) => ({ tenantId: ctx.tenantId, userId, permission, grantedBy: ctx.userId })),
        );
    }
    await writeAudit(tx, {
      action: "update",
      entityType: "user_permission",
      entityId: userId,
      details: { permissions: next },
    });
    return { ok: true };
  });
}
