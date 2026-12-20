import "server-only";
import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { MODULES, moduleEntry } from "@/modules/registry";
import { tenantModules } from "./modules";

export interface NavItem {
  href: string;
  /** Text auf der Startseite (Handy). */
  label: string;
  /** Kürzerer Text für die Seitenleiste am großen Bildschirm. */
  short?: string;
  /** Pfad, unter dem der Eintrag als aktuelle Seite gilt (Standard: `href`). */
  match?: string;
}

/** Bereiche, die diese Person sehen darf (Startseite und Seitenleiste). */
export async function navItems(ctx: TenantContext): Promise<NavItem[]> {
  const enabled = await tenantModules(ctx);
  const items: NavItem[] = [];
  if (can(ctx, "sites.view")) items.push({ href: "/baustellen", label: "Baustellen" });
  for (const m of MODULES) {
    if (enabled.includes(m.id) && (!m.permission || can(ctx, m.permission))) {
      items.push({ href: moduleEntry(m, (p) => can(ctx, p)), label: m.name, short: m.short, match: m.href });
    }
  }
  if (can(ctx, "users.view")) items.push({ href: "/team", label: "Team und Einladungen", short: "Team" });
  if (can(ctx, "imports.manage")) items.push({ href: "/verwaltung/importe", label: "WinWorker-Importe" });
  if (can(ctx, "audit.view")) {
    items.push({
      href: "/verwaltung/protokoll",
      label: "Protokoll (wer hat was geändert)",
      short: "Protokoll",
    });
  }
  if (can(ctx, "permissions.manage")) {
    items.push({ href: "/verwaltung/rechte", label: "Rechte und Zuständigkeiten", short: "Rechte" });
  }
  items.push({ href: "/suche", label: "Suchen" });
  items.push({ href: "/hilfe", label: "Hilfe" });
  items.push({ href: "/konto", label: "Mein Konto (Darstellung, Daten, Anmeldungen)", short: "Mein Konto" });
  items.push({
    href: "/geraet",
    label: "Dieses Handy (App, Benachrichtigungen, Kamera)",
    short: "Dieses Gerät",
  });
  return items;
}
