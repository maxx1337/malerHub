import type { Permission } from "@malerhub/auth";
import { licenseCheckModule } from "./license-check/module";
import { reportsModule } from "./reports/module";

/**
 * Modul-Registry. Module sind getrennte Feature-Ordner und pro Betrieb aktivierbar über
 * `tenants.settings.modules` (pflegt der Betreiber: `pnpm db:module`).
 */
export interface ModuleDefinition {
  id: string;
  name: string;
  /** Einstieg in der App. */
  href: string;
  /** Wer den Eintrag auf der Startseite sieht. `null` = alle (Inhalt prüft selbst). */
  permission: Permission | null;
}

export const MODULES: readonly ModuleDefinition[] = [licenseCheckModule, reportsModule];

export function enabledModuleIds(settings: unknown): string[] {
  const modules = (settings as { modules?: unknown } | null)?.modules;
  return Array.isArray(modules) ? modules.filter((m): m is string => typeof m === "string") : [];
}
