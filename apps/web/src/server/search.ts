import { can } from "@malerhub/auth";
import type { AppDatabase, TenantContext } from "@malerhub/db";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "@/modules/announcements/domain";
import { searchAnnouncements } from "@/modules/announcements/search";
import { MODULE_ID as REPORTS_MODULE } from "@/modules/reports/domain";
import { searchReports } from "@/modules/reports/search";
import { HITS_PER_GROUP, type SearchGroup } from "@/modules/search";
import { MODULE_ID as TRAINING_MODULE } from "@/modules/training/domain";
import { searchTrainings } from "@/modules/training/search";
import { searchSites } from "./sites";

/** Ein Bereich aus der Navigation (siehe `navItems`). */
export interface SearchArea {
  href: string;
  label: string;
}

const norm = (s: string) => s.toLocaleLowerCase("de-DE");

/** Bereiche, deren Name den Suchtext enthält (z. B. „protokoll“ → Protokoll). */
export function matchAreas(areas: readonly SearchArea[], query: string): SearchGroup {
  const q = norm(query);
  return {
    id: "areas",
    title: "Bereiche",
    hits: areas
      .filter((a) => norm(a.label).includes(q))
      .map((a) => ({ id: a.href, title: a.label, href: a.href })),
  };
}

/**
 * Suche über alles, was diese Person sehen darf: Bereiche, Baustellen, Meldungen, Aushänge, Unterweisungen.
 * Rechte wie auf den Seiten (App) und RLS (Datenbank). Gibt nur Gruppen mit Treffern zurück.
 * `query` ist bereits bereinigt (`normalizeQuery`).
 */
export async function searchAll(
  db: AppDatabase,
  ctx: TenantContext,
  modules: readonly string[],
  areas: readonly SearchArea[],
  query: string,
): Promise<SearchGroup[]> {
  const groups: Promise<SearchGroup>[] = [Promise.resolve(matchAreas(areas, query))];
  if (can(ctx, "sites.view")) {
    const all = ctx.role !== "worker";
    const list = (q: string) => `/baustellen?${new URLSearchParams(all ? { q, alle: "1" } : { q })}`;
    groups.push(
      searchSites(db, ctx, query, HITS_PER_GROUP).then((rows) => ({
        id: "sites",
        title: "Baustellen",
        hits: rows.map((s) => ({
          id: s.id,
          title: `${s.number} – ${s.name}`,
          detail: [s.city, s.active ? null : "abgeschlossen"].filter(Boolean).join(" · ") || undefined,
          href: list(s.number),
        })),
        more:
          rows.length === HITS_PER_GROUP
            ? { href: list(query), label: "Alle Baustellen-Treffer" }
            : undefined,
      })),
    );
  }
  if (modules.includes(REPORTS_MODULE)) groups.push(searchReports(db, ctx, query, HITS_PER_GROUP));
  if (modules.includes(ANNOUNCEMENTS_MODULE)) {
    groups.push(searchAnnouncements(db, ctx, query, HITS_PER_GROUP));
  }
  if (modules.includes(TRAINING_MODULE)) groups.push(searchTrainings(db, ctx, query, HITS_PER_GROUP));
  return (await Promise.all(groups)).filter((g) => g.hits.length > 0);
}
