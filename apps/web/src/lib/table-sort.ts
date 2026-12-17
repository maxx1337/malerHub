/**
 * Sortierung von Tabellen über die URL (`?sort=<spalte>&ab=1`): teilbar, Zurück-Taste funktioniert,
 * sortiert wird auf dem Server. Gleiche Spalte erneut anklicken dreht die Richtung.
 */
export interface SortState<S extends string> {
  sort: S | undefined;
  descending: boolean;
}

type Param = string | string[] | undefined;

export function readSort<S extends string>(
  params: { sort?: Param; ab?: Param },
  columns: readonly S[],
  fallback: SortState<S> = { sort: undefined, descending: false },
): SortState<S> {
  const sort =
    typeof params.sort === "string" && columns.includes(params.sort as S) ? (params.sort as S) : undefined;
  if (!sort) return fallback;
  return { sort, descending: params.ab === "1" };
}

/** Ziel und aktuelle Richtung für den Kopf einer Spalte (`<SortTh {...sortLink(…)} />`). */
export function sortLink<S extends string>(
  base: string,
  keep: Record<string, string | undefined>,
  state: SortState<S>,
  column: S,
): { href: string; direction: "asc" | "desc" | null } {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(keep)) if (value) q.set(key, value);
  q.set("sort", column);
  const active = state.sort === column;
  if (active && !state.descending) q.set("ab", "1");
  return { href: `${base}?${q}`, direction: active ? (state.descending ? "desc" : "asc") : null };
}
