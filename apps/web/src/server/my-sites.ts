import { can } from "@malerhub/auth";
import type { AppDatabase, TenantContext } from "@malerhub/db";
import { addDays, berlinToday } from "@/modules/site-plan";
import { type MyAssignment, myAssignments } from "./site-plan";

/** Meine Woche: heute und die nächsten sechs Tage. */
export const WEEK_DAYS = 7;

export type MyWeek =
  | { status: "hidden" }
  | { status: "unlinked" }
  | { status: "error" }
  | { status: "ok"; range: { from: string; to: string }; assignments: MyAssignment[] };

/**
 * Eigene Einteilung für „Heute auf der Baustelle“ und „Meine Woche“. Fehler werden zum Zustand `error`,
 * damit die Startseite nicht ausfällt, nur weil die Einteilung nicht lädt (keine Details, keine Personendaten).
 * `hidden` ohne Recht auf Baustellen.
 */
export async function loadMyWeek(
  db: AppDatabase,
  ctx: TenantContext,
  days: number = WEEK_DAYS,
  now: Date = new Date(),
): Promise<MyWeek> {
  if (!can(ctx, "sites.view")) return { status: "hidden" };
  const from = berlinToday(now);
  const range = { from, to: addDays(from, days - 1) };
  try {
    const result = await myAssignments(db, ctx, range);
    if (!result.linked) return { status: "unlinked" };
    return { status: "ok", range, assignments: result.assignments };
  } catch {
    return { status: "error" };
  }
}
