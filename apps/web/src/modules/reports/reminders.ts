import { TIME_ZONE } from "@malerhub/shared/berlin";
/**
 * Erinnerungen „Erinnere mich in …“: feste Zeitspannen, berechnet in der Zeitzone Europe/Berlin
 * (Sommer-/Winterzeit). Reine Funktionen ohne Datenbank, testbar.
 */
export const REMINDER_PRESETS = ["1h", "3h", "tomorrow", "3d", "week"] as const;
export type ReminderPreset = (typeof REMINDER_PRESETS)[number];

export const REMINDER_LABEL: Record<ReminderPreset, string> = {
  "1h": "In 1 Stunde",
  "3h": "In 3 Stunden",
  tomorrow: "Morgen früh",
  "3d": "In 3 Tagen",
  week: "Nächste Woche",
};

export const isReminderPreset = (v: unknown): v is ReminderPreset =>
  REMINDER_PRESETS.includes(v as ReminderPreset);

/** Weiter als das in die Zukunft wird keine Erinnerung gesetzt. */
export const MAX_REMINDER_DAYS = 30;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Uhrzeit für „Morgen früh“, „In 3 Tagen“ und „Nächste Woche“. */
const MORNING_HOUR = 7;

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
});

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Uhrzeit an der Wand in Berlin (`weekday`: 0 = Sonntag). */
export function berlinParts(date: Date) {
  const p = Object.fromEntries(partsFormat.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: WEEKDAYS.indexOf(p.weekday ?? ""),
  };
}

/** Berliner Wanduhrzeit als UTC-Zeitpunkt (zweimal angenähert, damit die Zeitumstellung stimmt). */
export function berlinToUtc(year: number, month: number, day: number, hour: number, minute = 0): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = berlinParts(new Date(guess));
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += wall - shown;
  }
  return new Date(guess);
}

/** Frühmorgens (7:00 Berlin) am Tag in `days` Tagen. */
function morningIn(days: number, now: Date): Date {
  const p = berlinParts(now);
  const target = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return berlinToUtc(target.getUTCFullYear(), target.getUTCMonth() + 1, target.getUTCDate(), MORNING_HOUR);
}

/** Zeitpunkt der Erinnerung für eine Zeitspanne. */
export function remindAtFor(preset: ReminderPreset, now: Date): Date {
  switch (preset) {
    case "1h":
      return new Date(now.getTime() + HOUR_MS);
    case "3h":
      return new Date(now.getTime() + 3 * HOUR_MS);
    case "tomorrow":
      return morningIn(1, now);
    case "3d":
      return morningIn(3, now);
    case "week": {
      // Nächster Montag, auch wenn heute Montag ist.
      const weekday = berlinParts(now).weekday;
      return morningIn((8 - weekday) % 7 || 7, now);
    }
  }
}

/** Ist der Zeitpunkt zulässig (in der Zukunft, höchstens 30 Tage)? */
export const isValidRemindAt = (at: Date, now: Date): boolean =>
  at.getTime() > now.getTime() && at.getTime() <= now.getTime() + MAX_REMINDER_DAYS * DAY_MS;

const timeFormat = new Intl.DateTimeFormat("de-DE", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat("de-DE", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});

/** „heute, 14:30“, „morgen, 07:00“ oder „Mo., 21.12., 07:00“. */
export function formatRemindAt(at: Date, now: Date): string {
  const time = timeFormat.format(at);
  const dayOf = (d: Date) => {
    const p = berlinParts(d);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  const diff = Math.round((dayOf(at) - dayOf(now)) / DAY_MS);
  if (diff === 0) return `heute, ${time}`;
  if (diff === 1) return `morgen, ${time}`;
  return `${dateFormat.format(at)}, ${time}`;
}
