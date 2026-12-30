import type { GrantablePermission } from "@malerhub/db";

/** Ein Recht im Formular „Rechte“ mit den Rechten, die es einschließen. */
export interface GrantRule {
  permission: GrantablePermission;
  impliedBy: GrantablePermission[];
}

/**
 * Woher ein Recht kommt oder was sich beim Speichern ändert:
 * `base` Grundrecht der Rolle, `role` für die Rolle freigeschaltet, `implied` durch ein anderes Recht
 * eingeschlossen, `added`/`removed` noch nicht gespeichert, `own` gespeichert, `off` nicht vorhanden.
 */
export type GrantState = "base" | "role" | "implied" | "added" | "removed" | "own" | "off";

export interface GrantSelection {
  checked: ReadonlySet<GrantablePermission>;
  /** Zuletzt gespeichert (ohne eingeschlossene). */
  saved: readonly GrantablePermission[];
  base: readonly GrantablePermission[];
  inherited: readonly GrantablePermission[];
}

export function grantState({ permission, impliedBy }: GrantRule, s: GrantSelection): GrantState {
  if (s.base.includes(permission)) return "base";
  if (s.inherited.includes(permission)) return "role";
  if (impliedBy.some((p) => s.checked.has(p) || s.inherited.includes(p) || s.base.includes(p)))
    return "implied";
  if (s.checked.has(permission)) return s.saved.includes(permission) ? "own" : "added";
  return s.saved.includes(permission) ? "removed" : "off";
}

/** Ob die Person oder Rolle das Recht in diesem Zustand hat. */
export const isGranted = (state: GrantState) => state !== "off" && state !== "removed";

/**
 * Tatsächliche Auswirkung des Speicherns, eingeschlossene Rechte mitgezählt: Wer „Erledigen“ abwählt,
 * verliert auch „Sehen“, falls es nicht anders freigeschaltet ist.
 */
export function grantChanges<T extends GrantRule>(rules: readonly T[], s: GrantSelection) {
  const before = { ...s, checked: new Set(s.saved) };
  const had = (r: T) => isGranted(grantState(r, before));
  const has = (r: T) => isGranted(grantState(r, s));
  return {
    added: rules.filter((r) => has(r) && !had(r)),
    removed: rules.filter((r) => had(r) && !has(r)),
  };
}
