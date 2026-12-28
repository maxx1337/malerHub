import "server-only";
import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { MODULES, moduleEntry } from "@/modules/registry";
import { tenantModules } from "./modules";

/** Abschnitt der Navigation (docs/design.md): Hauptbereiche, Verwaltung, Suche und Hilfe, Benutzerprofil. */
export type NavGroup = "main" | "admin" | "help" | "profile";

export interface NavItem {
  href: string;
  label: string;
  group: NavGroup;
  /** Fester Platz in der Bottom-Navigation (unter 1024 px), sonst unter „Mehr“. */
  tab?: boolean;
  /** Pfad, unter dem der Eintrag als aktuelle Seite gilt (Standard: `href`). */
  match?: string;
}

/**
 * Bereiche, die diese Person sehen darf, in der Reihenfolge der Navigation (ohne „Heute“, den gibt es
 * immer). Nicht berechtigte oder im Betrieb abgeschaltete Bereiche fehlen.
 */
export async function navItems(ctx: TenantContext): Promise<NavItem[]> {
  const enabled = await tenantModules(ctx);
  const items: NavItem[] = [];
  if (can(ctx, "sites.view"))
    items.push({ href: "/baustellen", label: "Baustellen", group: "main", tab: true });
  for (const m of MODULES) {
    if (enabled.includes(m.id) && (!m.permission || can(ctx, m.permission))) {
      items.push({
        href: moduleEntry(m, (p) => can(ctx, p)),
        label: m.short ?? m.name,
        match: m.href,
        group: "main",
        tab: m.tab,
      });
    }
  }
  if (can(ctx, "users.view")) items.push({ href: "/team", label: "Team", group: "admin" });
  if (can(ctx, "imports.manage"))
    items.push({ href: "/verwaltung/importe", label: "WinWorker-Importe", group: "admin" });
  if (can(ctx, "audit.view"))
    items.push({ href: "/verwaltung/protokoll", label: "Protokoll", group: "admin" });
  if (can(ctx, "permissions.manage"))
    items.push({ href: "/verwaltung/rechte", label: "Rechte", group: "admin" });
  if (can(ctx, "branding.manage"))
    items.push({ href: "/verwaltung/betrieb", label: "Erscheinungsbild", group: "admin" });
  items.push({ href: "/suche", label: "Suchen", group: "help" });
  items.push({ href: "/hilfe", label: "Hilfe", group: "help" });
  items.push({ href: "/konto", label: "Mein Konto", group: "profile" });
  items.push({ href: "/geraet", label: "Dieses Gerät", group: "profile" });
  return items;
}
