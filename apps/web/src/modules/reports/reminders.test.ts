import { describe, expect, it } from "vitest";
import {
  berlinParts,
  formatRemindAt,
  isValidRemindAt,
  MAX_REMINDER_DAYS,
  REMINDER_PRESETS,
  remindAtFor,
} from "./reminders";

const wall = (d: Date) => {
  const p = berlinParts(d);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
};

describe("Erinnerungs-Zeitspannen (Europe/Berlin)", () => {
  // Mittwoch, 16.12.2026, 14:30 Berlin (Winterzeit, UTC+1)
  const wed = new Date("2026-12-16T13:30:00Z");

  it("Stunden sind echte Stunden", () => {
    expect(remindAtFor("1h", wed).toISOString()).toBe("2026-12-16T14:30:00.000Z");
    expect(remindAtFor("3h", wed).toISOString()).toBe("2026-12-16T16:30:00.000Z");
  });

  it("morgen früh, in 3 Tagen und nächste Woche jeweils 7:00 Berlin", () => {
    expect(wall(remindAtFor("tomorrow", wed))).toBe("2026-12-17 07:00");
    expect(wall(remindAtFor("3d", wed))).toBe("2026-12-19 07:00");
    expect(wall(remindAtFor("week", wed))).toBe("2026-12-21 07:00");
  });

  it("nächste Woche ist auch am Montag und Sonntag der folgende Montag", () => {
    expect(wall(remindAtFor("week", new Date("2026-12-14T10:00:00Z")))).toBe("2026-12-21 07:00");
    expect(wall(remindAtFor("week", new Date("2026-12-20T10:00:00Z")))).toBe("2026-12-21 07:00");
  });

  it("späte Abendstunde zählt nach Berliner Tag, nicht nach UTC", () => {
    // 23:30 Berlin am 16.12. ist 22:30 UTC, „morgen früh“ bleibt der 17.
    expect(wall(remindAtFor("tomorrow", new Date("2026-12-16T22:30:00Z")))).toBe("2026-12-17 07:00");
    // 00:30 Berlin am 17.12. (23:30 UTC am 16.): morgen ist der 18.
    expect(wall(remindAtFor("tomorrow", new Date("2026-12-16T23:30:00Z")))).toBe("2026-12-18 07:00");
  });

  it("Umstellung auf Sommerzeit (28.3.2026): 7:00 bleibt 7:00 Wanduhr", () => {
    const sat = new Date("2026-03-28T12:00:00Z");
    const at = remindAtFor("tomorrow", sat);
    expect(wall(at)).toBe("2026-03-29 07:00");
    expect(at.toISOString()).toBe("2026-03-29T05:00:00.000Z");
    expect(wall(remindAtFor("3d", new Date("2026-03-27T12:00:00Z")))).toBe("2026-03-30 07:00");
  });

  it("Umstellung auf Winterzeit (25.10.2026): 7:00 bleibt 7:00 Wanduhr", () => {
    const sat = new Date("2026-10-24T12:00:00Z");
    const at = remindAtFor("tomorrow", sat);
    expect(wall(at)).toBe("2026-10-25 07:00");
    expect(at.toISOString()).toBe("2026-10-25T06:00:00.000Z");
    expect(wall(remindAtFor("week", new Date("2026-10-22T12:00:00Z")))).toBe("2026-10-26 07:00");
  });

  it("alle Zeitspannen liegen in der Zukunft und innerhalb von 30 Tagen", () => {
    for (const preset of REMINDER_PRESETS) expect(isValidRemindAt(remindAtFor(preset, wed), wed)).toBe(true);
    expect(isValidRemindAt(wed, wed)).toBe(false);
    expect(isValidRemindAt(new Date(wed.getTime() + (MAX_REMINDER_DAYS + 1) * 86_400_000), wed)).toBe(false);
  });

  it("Anzeige: heute, morgen, sonst Wochentag und Datum", () => {
    expect(formatRemindAt(remindAtFor("3h", wed), wed)).toBe("heute, 17:30");
    expect(formatRemindAt(remindAtFor("tomorrow", wed), wed)).toBe("morgen, 07:00");
    expect(formatRemindAt(remindAtFor("week", wed), wed)).toBe("Mo., 21.12., 07:00");
  });
});
