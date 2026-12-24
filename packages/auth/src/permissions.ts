import {
  GRANT_IMPLIES,
  GRANTABLE_PERMISSIONS,
  GRANTABLE_ROLES,
  type GrantablePermission,
  type RoleKey,
} from "@malerhub/db";

/**
 * Zentrale App-Autorisierung (erste Schicht, zusätzlich zu RLS).
 * Jede Aktion wird hier einer Liste erlaubter Rollen zugeordnet.
 * Neue Rechte nur hier ergänzen; RLS-Policies müssen dazu passen.
 */
export const PERMISSIONS = {
  /** Liste der Mitarbeitenden ansehen. */
  "users.view": ["admin", "office", "management"],
  /** Mitarbeitende anlegen (Büro nie mit Admin-Rolle, siehe canAssignRole). */
  "users.create": ["admin", "office"],
  /** Rolle ändern, sperren/entsperren (Büro nie bei Admins, siehe assignableRoles). */
  "users.manage": ["admin", "office"],
  /** Gesperrte Personen endgültig löschen. */
  "users.delete": ["admin"],
  /** Einladungslink erzeugen, Anmeldungen zurücksetzen. */
  "invitations.create": ["admin", "office"],
  /** Audit-Log lesen (keine Auswertung durch Vorgesetzte). */
  "audit.view": ["admin"],
  /** Baustellen ansehen (Baustelle: nur aktive, ohne Kunden – RLS). */
  "sites.view": ["admin", "office", "management", "worker"],
  /** WinWorker-Importe: zurückgehaltene Läufe freigeben oder verwerfen. */
  "imports.manage": ["admin"],
  /** Meldungen: alle Meldungen des Betriebs sehen (Baustelle sieht nur eigene – RLS). */
  "reports.view": ["admin", "office", "management"],
  /** Meldungen: als erledigt markieren oder wieder öffnen. */
  "reports.manage": ["admin", "office"],
  /** Aushänge: anlegen, ändern, löschen (lesen dürfen alle im Betrieb). */
  "announcements.manage": ["admin", "office"],
  /** Führerscheinkontrolle: Übersicht und PDF-Nachweis (Halterhaftung, ohne Fotos). */
  "license.view": ["admin", "office", "management"],
  /** Führerscheinkontrolle: Fahrer, Klassen, Zuständige Person und Prüfzeitraum festlegen. */
  "license.manage": ["admin", "office"],
  /** Führerscheinkontrolle: Fotos ansehen und Prüfung bestätigen/ablehnen (nie die eigene). */
  "license.review": ["admin", "office"],
  /** Unterweisungen: Übersicht und Nachweise des Betriebs sehen (ohne Rückfragen). */
  "training.view": ["admin", "office", "management"],
  /** Unterweisungen: Themen, Inhalte, Zuweisungen; Nachweise stornieren. */
  "training.manage": ["admin", "office"],
  /** Unterweisungen: Gespräche bestätigen (nie das eigene) und Rückfragen beantworten. */
  "training.instruct": ["admin", "office"],
  /** Rechte für Rollen und Personen freischalten (ADR 0031). Selbst nie freischaltbar. */
  "permissions.manage": ["admin"],
  /** Betrieb: Anzeigename, Symbol, Logo und Kontaktdaten ändern (lesen alle im Betrieb). */
  "branding.manage": ["admin"],
} as const satisfies Record<string, readonly RoleKey[]>;

export type Permission = keyof typeof PERMISSIONS;

export interface Actor {
  role: RoleKey;
  /**
   * Zusätzlich freigeschaltete Rechte (ADR 0031), geladen mit der Sitzung über
   * `app_permission_grants()`. Wirkt nur innerhalb der Obergrenze (`isGrantable`).
   */
  grants?: readonly string[];
}

export class ForbiddenError extends Error {
  constructor(readonly permission: Permission) {
    super(`Keine Berechtigung: ${permission}`);
    this.name = "ForbiddenError";
  }
}

/** Darf dieses Recht für diese Rolle freigeschaltet werden (Obergrenze, ADR 0031)? */
export function isGrantable(role: RoleKey, permission: string): permission is GrantablePermission {
  return (
    (GRANTABLE_ROLES as readonly string[]).includes(role) &&
    (GRANTABLE_PERMISSIONS as readonly string[]).includes(permission)
  );
}

/** Freigeschaltetes Recht samt eingeschlossener (z. B. Erledigen schließt Sehen ein). */
export function withImplied(permissions: readonly GrantablePermission[]): GrantablePermission[] {
  const all = new Set<GrantablePermission>(permissions);
  for (const p of permissions) for (const implied of GRANT_IMPLIES[p] ?? []) all.add(implied);
  return GRANTABLE_PERMISSIONS.filter((p) => all.has(p));
}

/** Standard der Rolle aus `PERMISSIONS` (ohne Freischaltungen). */
export function roleHas(role: RoleKey, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly RoleKey[]).includes(role);
}

export function can(actor: Actor, permission: Permission): boolean {
  if (roleHas(actor.role, permission)) return true;
  return isGrantable(actor.role, permission) && (actor.grants?.includes(permission) ?? false);
}

/** Wirft `ForbiddenError`, wenn die Rolle die Aktion nicht darf. */
export function authorize(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw new ForbiddenError(permission);
}

/** Welche Rollen darf jemand vergeben? Büro nie Admin (wie RLS `users_insert`). */
export function assignableRoles(actor: Actor): RoleKey[] {
  if (actor.role === "admin") return ["admin", "office", "management", "worker"];
  if (actor.role === "office") return ["office", "management", "worker"];
  return [];
}
