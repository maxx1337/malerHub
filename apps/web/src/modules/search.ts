/**
 * Suche über Bereiche, Baustellen und Module. Die Suchanfrage wird nirgends gespeichert oder
 * protokolliert (sie kann Namen enthalten). Bewusst keine Suche nach Personen in fremden Inhalten
 * (kein Filter nach Person, AGENTS.md).
 */
export interface SearchHit {
  /** Stabil je Treffer (React-Key, Tests). */
  id: string;
  title: string;
  detail?: string;
  href: string;
}

export interface SearchGroup {
  id: string;
  title: string;
  hits: SearchHit[];
  /** Link zur vollständigen Liste, wenn es mehr Treffer gibt. */
  more?: { href: string; label: string };
}

export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 100;
/** Höchstens so viele Treffer je Gruppe. */
export const HITS_PER_GROUP = 8;

/** Suchtext bereinigen; `null`, wenn er zu kurz ist. */
export function normalizeQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const q = raw.trim().replace(/\s+/g, " ").slice(0, MAX_QUERY_LENGTH);
  return q.length >= MIN_QUERY_LENGTH ? q : null;
}

/** `%` und `_` in Suchtexten wörtlich nehmen (für `ilike`). */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Auszug um die Fundstelle, damit man den Treffer erkennt. */
export function excerpt(text: string, query: string, max = 120): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const at = flat.toLocaleLowerCase("de-DE").indexOf(query.toLocaleLowerCase("de-DE"));
  const start = at < 0 ? 0 : Math.max(0, Math.min(at - 30, flat.length - max));
  const part = flat.slice(start, start + max).trim();
  return `${start > 0 ? "…" : ""}${part}${start + max < flat.length ? "…" : ""}`;
}
