import type { OverviewRow } from "./service";

export const OVERVIEW_FILTERS = ["alle", "handeln"] as const;
export type OverviewFilter = (typeof OVERVIEW_FILTERS)[number];
export const OVERVIEW_SORTS = ["name", "gueltig", "geprueft"] as const;
export type OverviewSort = (typeof OVERVIEW_SORTS)[number];

export const isOverviewFilter = (v: unknown): v is OverviewFilter =>
  OVERVIEW_FILTERS.includes(v as OverviewFilter);
export const isOverviewSort = (v: unknown): v is OverviewSort => OVERVIEW_SORTS.includes(v as OverviewSort);

/** Braucht jemand im Büro etwas zu tun oder ist der Nachweis in Gefahr? */
export function needsAttention(row: OverviewRow): boolean {
  return row.state !== "approved" || row.expiresSoon || row.missingClasses.length > 0;
}

/** Datum ohne Wert (unbefristet, nie geprüft) kommt bei aufsteigender Sortierung ans Ende. */
const key = (row: OverviewRow, sort: OverviewSort): string | null => {
  if (sort === "gueltig") return row.latestApproved?.licenseExpiresOn ?? null;
  if (sort === "geprueft") return row.latestApproved?.checkedOn ?? null;
  return row.displayName.toLocaleLowerCase("de-DE");
};

export function viewOverview(
  rows: OverviewRow[],
  opts: { filter?: OverviewFilter; sort?: OverviewSort; descending?: boolean },
): OverviewRow[] {
  const sort = opts.sort ?? "name";
  const filtered = opts.filter === "handeln" ? rows.filter(needsAttention) : rows;
  const sign = opts.descending ? -1 : 1;
  return [...filtered].sort((a, b) => {
    const ka = key(a, sort);
    const kb = key(b, sort);
    if (ka === kb) return a.displayName.localeCompare(b.displayName, "de-DE");
    if (ka === null) return 1;
    if (kb === null) return -1;
    return ka < kb ? -sign : sign;
  });
}
