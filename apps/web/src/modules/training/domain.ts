import { berlinDay } from "@malerhub/shared/berlin";
import * as z from "zod";

/**
 * Reine Fachlogik der Sicherheitsunterweisung (ohne Datenbank, testbar), siehe ADR 0035.
 * Datumswerte als `YYYY-MM-DD` (Kalendertag in deutscher Zeit).
 */
export const MODULE_ID = "training";

/** So früh vor Ablauf kann und soll die nächste Unterweisung beginnen (auch erster Hinweis per Push). */
const LEAD_DAYS = 30;
/** Bei kurzen Abständen höchstens die halbe Zeit, sonst wäre ein Nachweis nie gültig. */
export const leadDays = (intervalMonths: number): number => Math.min(LEAD_DAYS, intervalMonths * 15);
/** Aufbewahrung der Nachweise: bis Ende des dritten Jahres nach der Unterschrift (docs/privacy.md). */
export const RETENTION_YEARS = 3;

/** Mindestens jährlich (§ 4 DGUV Vorschrift 1). Die Datenbank ließe mehr zu. */
export const MAX_INTERVAL = 12;
const INTERVAL_MESSAGE = `Der Abstand muss zwischen 1 und ${MAX_INTERVAL} Monaten liegen.`;
export const MAX_TITLE = 120;
export const MAX_BODY = 20_000;
export const MAX_QUESTIONS = 20;
export const MAX_OPTIONS = 6;
export const MAX_INQUIRY = 1000;
export const MAX_ANSWER = 2000;
/** Base64-Zeichen eines Unterschriftsbildes (etwa 100 KB PNG, wie der CHECK in der Datenbank). */
export const MAX_SIGNATURE_CHARS = 140_000;

const DAY_MS = 24 * 60 * 60 * 1000;

export const today = (now: Date = new Date()): string => berlinDay(now);

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Tag + n Monate (Monatsende wird gekappt: 31.08. + 6 Monate = 28./29.02.). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Deutsches Datum für die Anzeige: 2026-03-01 → 01.03.2026. */
export function formatDay(day: string | null | undefined): string {
  if (!day) return "–";
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}

export const intervalLabel = (months: number): string =>
  months === 1 ? "jeden Monat" : months === 12 ? "jedes Jahr" : `alle ${months} Monate`;

/** Letzter Tag der Aufbewahrung eines Nachweises oder Gesprächs. */
export const retainUntil = (day: string): string => `${Number(day.slice(0, 4)) + RETENTION_YEARS}-12-31`;

export interface DueFacts {
  dueOn: string;
  dueSetAt: Date;
  intervalMonths: number;
  /** Letzter gültiger, unterschriebener Nachweis. */
  lastSignedAt: Date | null;
}

/** Nächste Fälligkeit. Ein nach dem letzten Nachweis gesetzter Termin geht vor (z. B. nach einem Unfall). */
export function nextDue(f: DueFacts): string {
  if (!f.lastSignedAt || f.dueSetAt > f.lastSignedAt) return f.dueOn;
  return addMonths(berlinDay(f.lastSignedAt), f.intervalMonths);
}

/**
 * Stand je Person und Thema: `learn` Inhalt offen, `talk` bestanden und wartet auf das Gespräch,
 * `sign` nur noch unterschreiben, `done` gültig.
 */
export type TrainingState = "learn" | "talk" | "sign" | "done";

export function trainingState(
  f: DueFacts & {
    /** Bestandener, noch nicht unterschriebener Nachweis. */
    open: { talkRequired: boolean } | null;
    /** Bestätigtes Gespräch, das noch zu keinem Nachweis gehört. */
    talkHeld: boolean;
  },
  day: string,
): TrainingState {
  if (f.open) return f.open.talkRequired && !f.talkHeld ? "talk" : "sign";
  if (f.lastSignedAt && nextDue(f) > addDays(day, leadDays(f.intervalMonths))) return "done";
  return "learn";
}

/** Zählt ein bestätigtes Gespräch für den nächsten Nachweis? Nicht älter als ein Jahr oder der letzte Nachweis. */
export const talkCounts = (heldOn: string, lastSignedAt: Date | null, day: string): boolean =>
  heldOn >= addMonths(day, -12) && (!lastSignedAt || heldOn >= berlinDay(lastSignedAt));

// --- Quiz ---

export interface QuizQuestion {
  text: string;
  options: string[];
  correct: number[];
  hint: string;
}
/** Frage, wie sie der Browser bekommt: ohne richtige Antworten und ohne Erklärung. */
export interface PublicQuestion {
  text: string;
  options: string[];
  multiple: boolean;
}

export const toPublicQuestion = (q: QuizQuestion): PublicQuestion => ({
  text: q.text,
  options: q.options,
  multiple: q.correct.length > 1,
});

export interface QuizMistake {
  index: number;
  hint: string;
}

/** Falsch beantwortete Fragen. Bestanden ist, wer alle richtig hat; Wiederholen geht beliebig oft. */
export function gradeQuiz(questions: readonly QuizQuestion[], answers: readonly number[][]): QuizMistake[] {
  return questions.flatMap((q, index) => {
    const given = new Set(answers[index] ?? []);
    const right = given.size === q.correct.length && q.correct.every((c) => given.has(c));
    return right ? [] : [{ index, hint: q.hint }];
  });
}

// --- Eingaben (Zod) ---

const line = (max: number, message: string) => z.string().trim().min(1, message).max(max, message);

const videoUrl = z
  .string()
  .trim()
  .max(500)
  .transform((v) => v || null)
  .refine((v) => v === null || (URL.canParse(v) && new URL(v).protocol === "https:"), {
    message: "Die Adresse des Videos muss mit https:// beginnen.",
  });

export const topicInput = z
  .object({
    title: line(MAX_TITLE, "Bitte einen Namen für das Thema angeben."),
    intervalMonths: z.coerce
      .number({ message: "Bitte den Abstand in Monaten angeben." })
      .int()
      .min(1, INTERVAL_MESSAGE)
      .max(MAX_INTERVAL, INTERVAL_MESSAGE),
    hazardous: z.boolean(),
    talkRequired: z.boolean(),
    paperRequired: z.boolean(),
    videoUrl,
  })
  // Gefahrstoffe: Gespräch ist Pflicht (§ 14 GefStoffV), auch wenn das Formular etwas anderes schickt.
  .transform((t) => ({ ...t, talkRequired: t.talkRequired || t.hazardous }));

const question = z
  .object({
    text: line(300, "Jede Frage braucht einen Text (höchstens 300 Zeichen)."),
    options: z
      .array(line(200, "Jede Antwort braucht einen Text (höchstens 200 Zeichen)."))
      .min(2, "Jede Frage braucht mindestens zwei Antworten.")
      .max(MAX_OPTIONS),
    correct: z
      .array(z.number().int().min(0))
      .min(1, "Bitte je Frage mindestens eine richtige Antwort ankreuzen."),
    hint: z.string().trim().max(500),
  })
  .refine((q) => q.correct.every((c) => c < q.options.length), {
    message: "Bitte die richtigen Antworten prüfen.",
  })
  .transform((q) => ({ ...q, correct: [...new Set(q.correct)].sort((a, b) => a - b) }));

/** Entwurf speichern: darf unvollständig sein, was da ist, muss stimmen. */
export const draftInput = z.object({
  kind: z.enum(["quiz", "scorm"]),
  body: z.string().trim().max(MAX_BODY, "Der Text ist zu lang."),
  questions: z.array(question).max(MAX_QUESTIONS),
});
export type DraftInput = z.infer<typeof draftInput>;

/** Was zum Veröffentlichen noch fehlt (leer = bereit). */
export function missingForPublish(draft: {
  kind: "quiz" | "scorm";
  body: string;
  questions: readonly unknown[];
  packageReady: boolean;
}): string[] {
  const missing: string[] = [];
  if (!draft.body.trim()) missing.push(draft.kind === "quiz" ? "Lerntext" : "Inhalt in Stichworten");
  if (draft.kind === "quiz" && draft.questions.length === 0) missing.push("mindestens eine Quizfrage");
  if (draft.kind === "scorm" && !draft.packageReady) missing.push("Lernpaket");
  return missing;
}

const isoDay = z.iso.date("Bitte ein Datum angeben.");
const people = z.array(z.uuid()).min(1, "Bitte mindestens eine Person wählen.").max(500);

export const assignInput = z.object({
  topicId: z.uuid(),
  userIds: people,
  dueOn: isoDay,
  /** Leer: Abstand des Themas. */
  intervalMonths: z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.coerce.number().int().min(1, INTERVAL_MESSAGE).max(MAX_INTERVAL, INTERVAL_MESSAGE).nullable(),
  ),
});

export const templatesInput = z
  .array(z.string().max(50))
  .min(1, "Bitte mindestens ein Thema wählen.")
  .max(100);

export const talkInput = z.object({
  topicId: z.uuid(),
  userIds: people,
  heldOn: isoDay,
});

export const inquiryInput = z.object({
  topicId: z.uuid(),
  body: line(MAX_INQUIRY, "Bitte eine Frage mit höchstens 1000 Zeichen eingeben."),
});

export const answerInput = z.object({
  id: z.uuid(),
  answer: z
    .string()
    .trim()
    .max(MAX_ANSWER, "Die Antwort ist zu lang.")
    .transform((v) => v || null),
});

const PNG_START = "iVBORw0KGgo";
/** Unterschrift: gezeichnetes PNG (Base64 ohne `data:`) oder Bestätigung per Knopf. */
export const signatureInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("confirmed") }),
  z.object({
    kind: z.literal("drawn"),
    png: z.base64().max(MAX_SIGNATURE_CHARS).startsWith(PNG_START),
  }),
]);
export type SignatureInput = z.infer<typeof signatureInput>;

/** Zugang der Lernpakete im eigenen Rahmen (Auslieferung ohne Anmeldung, nur mit Schlüssel im Pfad). */
export const PACKAGE_PATH = "/lernpaket";
export const PACKAGE_UPLOAD_PATH = "/api/unterweisungen/pakete";
/** Teilgröße beim Hochladen: bleibt unter der 10-MB-Grenze von Proxy und Caddy. */
export const PACKAGE_PART_BYTES = 4 * 1024 * 1024;
export const MAX_PACKAGE_BYTES = 150 * 1024 * 1024;
export const packageParts = (byteSize: number): number => Math.ceil(byteSize / PACKAGE_PART_BYTES);
