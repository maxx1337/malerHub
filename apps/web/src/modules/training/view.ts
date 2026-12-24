import type { TopicItem } from "./content";
import type { TrainingState } from "./domain";
import type { TrainingRow } from "./queries";
import type { StoredRecord } from "./service";

/** Übersicht: Filter, Suche und Sortierung (rein, testbar). */

export const STATE_LABEL: Record<TrainingState, string> = {
  learn: "offen",
  talk: "Gespräch offen",
  sign: "Unterschrift offen",
  done: "gültig",
};

export const OVERVIEW_FILTERS = ["alle", "offen", "ueberfaellig", "gespraech", "papier"] as const;
export type OverviewFilter = (typeof OVERVIEW_FILTERS)[number];
export const FILTER_LABEL: Record<OverviewFilter, string> = {
  alle: "Alle",
  offen: "Zu erledigen",
  ueberfaellig: "Überfällig",
  gespraech: "Gespräch offen",
  papier: "Papierliste fehlt",
};
export const isOverviewFilter = (v: unknown): v is OverviewFilter =>
  (OVERVIEW_FILTERS as readonly unknown[]).includes(v);

export const OVERVIEW_SORTS = ["name", "thema", "stand", "zuletzt", "termin"] as const;
export type OverviewSort = (typeof OVERVIEW_SORTS)[number];

const MATCH: Record<OverviewFilter, (row: TrainingRow) => boolean> = {
  alle: () => true,
  offen: (r) => r.active && r.state !== "done",
  ueberfaellig: (r) => r.active && r.overdue,
  gespraech: (r) => r.active && r.state === "talk",
  papier: (r) => r.last?.paperMissing === true,
};

export const filterCount = (rows: readonly TrainingRow[], filter: OverviewFilter): number =>
  rows.filter(MATCH[filter]).length;

const lower = (s: string) => s.toLocaleLowerCase("de-DE");
const ORDER: TrainingState[] = ["learn", "talk", "sign", "done"];
const KEY: Record<OverviewSort, (row: TrainingRow) => string> = {
  name: (r) => lower(r.displayName),
  thema: (r) => lower(r.title),
  // Überfällige zuerst, dann nach Schritt.
  stand: (r) => `${r.overdue ? 0 : 1}${ORDER.indexOf(r.state)}`,
  zuletzt: (r) => r.last?.signedAt.toISOString() ?? "",
  termin: (r) => r.dueOn,
};

/** Trifft, wenn jedes Wort in Name oder Thema vorkommt. */
export function searchRows<T extends { displayName: string; title: string }>(
  rows: readonly T[],
  query: string,
): T[] {
  const words = lower(query).split(/\s+/).filter(Boolean);
  return rows.filter((r) => words.every((w) => lower(`${r.displayName} ${r.title}`).includes(w)));
}

export function viewRows(
  rows: readonly TrainingRow[],
  opts: { filter: OverviewFilter; sort?: OverviewSort; descending?: boolean },
): TrainingRow[] {
  const key = KEY[opts.sort ?? "name"];
  const sign = opts.descending ? -1 : 1;
  return rows
    .filter(MATCH[opts.filter])
    .sort((a, b) => sign * key(a).localeCompare(key(b), "de") || a.title.localeCompare(b.title, "de"));
}

export const RECORD_SORTS = ["name", "thema", "datum"] as const;
type RecordSort = (typeof RECORD_SORTS)[number];

export function sortRecords(
  records: readonly StoredRecord[],
  { sort, descending }: { sort?: RecordSort; descending: boolean },
): StoredRecord[] {
  const compare: Record<RecordSort, (a: StoredRecord, b: StoredRecord) => number> = {
    name: (a, b) => a.displayName.localeCompare(b.displayName, "de"),
    thema: (a, b) => a.title.localeCompare(b.title, "de"),
    datum: (a, b) => a.signedAt.getTime() - b.signedAt.getTime(),
  };
  const sign = descending ? -1 : 1;
  return [...records].sort((a, b) => sign * compare[sort ?? "datum"](a, b) || compare.datum(b, a));
}

export const TOPIC_SORTS = ["thema", "stand", "abstand", "personen"] as const;
type TopicSort = (typeof TOPIC_SORTS)[number];

/** Themenliste; archivierte stehen immer unten. */
export function sortTopics<T extends TopicItem>(
  topics: readonly T[],
  { sort, descending }: { sort?: TopicSort; descending: boolean },
): T[] {
  const status = (t: T) => (t.publishedAt ? (t.hasDraft ? 1 : 2) : 0);
  const compare: Record<TopicSort, (a: T, b: T) => number> = {
    thema: (a, b) => a.title.localeCompare(b.title, "de"),
    stand: (a, b) => status(a) - status(b),
    abstand: (a, b) => a.intervalMonths - b.intervalMonths,
    personen: (a, b) => a.people - b.people,
  };
  const sign = descending ? -1 : 1;
  return [...topics].sort(
    (a, b) =>
      Number(a.archived) - Number(b.archived) || sign * compare[sort ?? "thema"](a, b) || compare.thema(a, b),
  );
}
