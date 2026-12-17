import type { Permission } from "@malerhub/auth";
import { announcementsModule } from "./announcements/module";
import { licenseCheckModule } from "./license-check/module";
import { reportsModule } from "./reports/module";

/**
 * Modul-Registry. Module sind getrennte Feature-Ordner und pro Betrieb aktivierbar über
 * `tenants.settings.modules` (pflegt der Betreiber: `pnpm db:module`).
 */
export interface ModuleDefinition {
  id: string;
  name: string;
  /** Kürzerer Name für die Seitenleiste am Rechner. */
  short?: string;
  /** Einstieg in der App. */
  href: string;
  /** Wer den Eintrag auf der Startseite sieht. `null` = alle (Inhalt prüft selbst). */
  permission: Permission | null;
  /**
   * Anderer Einstieg für Personen mit diesem Recht, z. B. Büro direkt in die Liste aller Meldungen
   * statt ins Formular. Die Seite unter `href` bleibt erreichbar.
   */
  entryFor?: { permission: Permission; href: string };
}

/** Einstieg eines Moduls für diese Person (Startseite, Seitenleiste). */
export function moduleEntry(m: ModuleDefinition, mayUse: (p: Permission) => boolean): string {
  return m.entryFor && mayUse(m.entryFor.permission) ? m.entryFor.href : m.href;
}

export const MODULES: readonly ModuleDefinition[] = [licenseCheckModule, reportsModule, announcementsModule];

export function enabledModuleIds(settings: unknown): string[] {
  const modules = (settings as { modules?: unknown } | null)?.modules;
  return Array.isArray(modules) ? modules.filter((m): m is string => typeof m === "string") : [];
}
