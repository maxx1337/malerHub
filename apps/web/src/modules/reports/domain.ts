// Nur Typ-Import: domain.ts wird auch im Browser geladen (kein Datenbank-Code im Client-Bundle).
import type { ReportKind, ReportStatus } from "@malerhub/db";
import * as z from "zod";

/** Reine Fachlogik der Meldungen (ohne Datenbank, testbar). */
export const MODULE_ID = "reports";

/** Arten wie in `reports.kind` (Gleichheit prüft reports.test.ts). */
export const REPORT_KINDS = [
  "material",
  "defect",
  "damage",
  "concern",
  "obstruction",
  "extra",
  "other",
] as const satisfies readonly ReportKind[];

export const KIND_LABEL: Record<ReportKind, string> = {
  material: "Material fehlt",
  defect: "Mangel",
  damage: "Schaden",
  concern: "Bedenken",
  obstruction: "Behinderung",
  extra: "Zusatzleistung",
  other: "Sonstiges",
};

export const KIND_HINT: Record<ReportKind, string> = {
  material: "z. B. Farbe, Werkzeug oder Abdeckmaterial fehlt",
  defect: "z. B. Risse, Fehlstellen, Nacharbeit nötig",
  damage: "z. B. etwas ist kaputt gegangen oder verschmutzt",
  concern: "Untergrund oder Vorarbeit eines anderen Gewerks nicht in Ordnung. Vor dem Weiterarbeiten melden.",
  obstruction:
    "Ich kann nicht oder nur eingeschränkt arbeiten, z. B. kein Zugang, kein Strom, anderes Gewerk im Weg.",
  extra: "Kunde wünscht mehr oder etwas anderes als beauftragt. Vor dem Ausführen melden.",
  other: "alles andere für das Büro",
};

/** Arten mit Anzeigepflicht gegenüber dem Auftraggeber (VOB/B): das Büro muss zeitnah schriftlich handeln. */
export const NOTICE_KINDS: readonly ReportKind[] = ["concern", "obstruction", "extra"];

export const NOTICE_HINT: Partial<Record<ReportKind, string>> = {
  concern: "Frist beachten: Bedenken dem Auftraggeber zeitnah schriftlich anzeigen (VOB/B).",
  obstruction: "Frist beachten: Behinderung dem Auftraggeber zeitnah schriftlich anzeigen (VOB/B).",
  extra: "Frist beachten: Zusatzleistung vor der Ausführung mit dem Auftraggeber schriftlich klären (VOB/B).",
};

export const STATUS_LABEL: Record<ReportStatus, string> = {
  open: "Offen",
  in_progress: "In Arbeit",
  done: "Erledigt",
};

/** Status mitten im Text (Suche, Datenexport). */
export const STATUS_WORD: Record<ReportStatus, string> = {
  open: "offen",
  in_progress: "in Arbeit",
  done: "erledigt",
};

/** Erlaubte Übergänge (Ziel je Ausgangsstatus). */
export const STATUS_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  open: ["in_progress", "done"],
  in_progress: ["done", "open"],
  done: ["open"],
};

/** `%`, `_` und `\` in Suchtexten wörtlich nehmen (ilike-Muster). */
export const escapeLike = (v: string): string => v.replace(/[\\%_]/g, (c) => `\\${c}`);

export const MAX_TEXT_LENGTH = 1000;

/**
 * Erledigte Meldungen werden nach dieser Frist samt Foto gelöscht (docs/privacy.md).
 * Offene Meldungen bleiben, bis das Büro sie erledigt.
 */
export const DONE_RETENTION_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Ab wann eine erledigte Meldung gelöscht wird. */
export const deleteDoneBefore = (now: Date): Date => new Date(now.getTime() - DONE_RETENTION_DAYS * DAY_MS);

/** Tafel (Büro): erledigte Meldungen nur der letzten Tage, ältere stehen in der Liste. */
export const BOARD_DONE_DAYS = 7;

/** Ab wann eine erledigte Meldung noch in der Tafel steht. */
export const boardDoneSince = (now: Date): Date => new Date(now.getTime() - BOARD_DONE_DAYS * DAY_MS);

/** Zeitspanne als Text im Dativ („5 Stunden“, „3 Tagen“), passend nach „seit“ und „vor“. */
export function formatSpan(from: Date, now: Date): string {
  const hours = Math.floor(Math.max(0, now.getTime() - from.getTime()) / (60 * 60 * 1000));
  if (hours < 1) return "weniger als 1 Stunde";
  if (hours < 24) return hours === 1 ? "1 Stunde" : `${hours} Stunden`;
  const days = Math.floor(hours / 24);
  if (days < 14) return days === 1 ? "1 Tag" : `${days} Tagen`;
  const weeks = Math.floor(days / 7);
  return `${weeks} Wochen`;
}

/** „seit 3 Tagen“ (Alter einer offenen Meldung). */
export const formatAge = (createdAt: Date, now: Date): string => `seit ${formatSpan(createdAt, now)}`;

/** „vor 2 Tagen“. */
export const formatAgo = (at: Date, now: Date): string => `vor ${formatSpan(at, now)}`;

/** Felder einer neuen Meldung (aus dem Outbox-Formular, alles Text). */
export const reportInput = z.object({
  kind: z.enum(REPORT_KINDS),
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  /** Leer = ohne Baustelle (z. B. Lager). */
  siteId: z
    .union([z.uuid(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
});
export type ReportInput = z.infer<typeof reportInput>;

/**
 * Eigene Einteilung auf einer Baustelle, ohne Termin: `today` oder `next` (nächste Tage), bezogen auf
 * den Tag `asOf` (`YYYY-MM-DD`), für den der Server sie ermittelt hat.
 */
export interface SitePlan {
  when: "today" | "next";
  asOf: string;
}

/** Baustelle zur Auswahl im Formular. Ohne `plan`: nicht eingeplant oder Einteilung unbekannt. */
export interface SiteOption {
  id: string;
  label: string;
  plan?: SitePlan;
}

/**
 * Eingeplante Baustellen nach oben: erst heute, dann die nächsten Tage, der Rest wie übergeben.
 * `assignments` sind nach Beginn sortiert; jede Baustelle steht nur einmal in der Liste.
 */
export function sortByPlan(
  options: readonly SiteOption[],
  assignments: readonly { siteId: string; startDate: string }[],
  today: string,
): SiteOption[] {
  const byId = new Map(options.map((o) => [o.id, o]));
  const pick = (when: SitePlan["when"], rows: typeof assignments): SiteOption[] =>
    rows.flatMap(({ siteId }) => {
      const option = byId.get(siteId);
      return option && byId.delete(siteId) ? [{ ...option, plan: { when, asOf: today } }] : [];
    });
  return [
    ...pick(
      "today",
      assignments.filter((a) => a.startDate <= today),
    ),
    ...pick(
      "next",
      assignments.filter((a) => a.startDate > today),
    ),
    ...byId.values(),
  ];
}

/**
 * Gruppen der Auswahl, nur mit Inhalt. Ohne Einteilung eine Gruppe ohne Überschrift.
 * Ist die Einteilung nicht von `today` (ohne Netz gespeichert oder Seite seit gestern offen), wäre
 * „heute“ falsch: dann eine gemeinsame Gruppe „Zuletzt eingeplant“.
 */
export function groupSiteOptions<T extends SiteOption>(
  sites: readonly T[],
  today: string,
): { label: string | null; sites: T[] }[] {
  const planned = sites.filter((s) => s.plan);
  const rest = sites.filter((s) => !s.plan);
  const groups = planned.every((s) => s.plan?.asOf === today)
    ? [
        { label: "Heute eingeplant", sites: planned.filter((s) => s.plan?.when === "today") },
        { label: "Nächste Tage eingeplant", sites: planned.filter((s) => s.plan?.when === "next") },
      ]
    : [{ label: "Zuletzt eingeplant", sites: planned }];
  return [...groups, { label: planned.length > 0 ? "Weitere Baustellen" : null, sites: rest }].filter(
    (g) => g.sites.length > 0,
  );
}

export const MAX_REPLY_LENGTH = 500;

export const statusInput = z.object({
  reportId: z.uuid(),
  status: z.enum(["open", "in_progress", "done"]),
  /** Antwort an die meldende Person beim Erledigen (freiwillig, leer = keine). */
  reply: z
    .string()
    .trim()
    .max(MAX_REPLY_LENGTH, `Antwort höchstens ${MAX_REPLY_LENGTH} Zeichen.`)
    .optional()
    .transform((v) => (v ? v : null)),
});
