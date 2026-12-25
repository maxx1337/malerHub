import { can } from "@malerhub/auth";
import type { AppDatabase, TenantContext } from "@malerhub/db";
import { counted, type TodayTask } from "../today";
import { formatDay } from "./domain";
import { myTrainings, openInquiries, overview, talkCandidates } from "./service";

const area = "training" as const;

/**
 * Unterweisungen für „Heute“: eigene offene Themen (jede Person), wartende Gespräche und Rückfragen
 * (Unterweisende), überfällige als Anzahl (Büro als Aufgabe, sonst als Info). Keine Namen.
 */
export async function trainingToday(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<TodayTask[]> {
  const tasks: TodayTask[] = [];
  const mine = (await myTrainings(db, ctx, now)).rows.filter((r) => r.state !== "done");
  const todo = mine.filter((r) => r.state !== "talk");
  const [first] = todo;
  if (first) {
    const due = todo.map((r) => r.dueOn).sort()[0];
    tasks.push({
      id: "training-mine",
      area,
      title:
        todo.length === 1
          ? first.state === "sign"
            ? `Unterweisung unterschreiben: ${first.title}`
            : `Unterweisung: ${first.title}`
          : `${counted(todo.length, "Unterweisung", "Unterweisungen")} offen`,
      short:
        todo.length === 1
          ? first.state === "sign"
            ? `Unterschreiben: ${first.title}`
            : first.title
          : undefined,
      detail: todo.some((r) => r.overdue)
        ? "Überfällig, bitte heute erledigen."
        : `Bitte bis ${formatDay(due)}.`,
      href: todo.length === 1 ? `/unterweisungen/${first.topicId}` : "/unterweisungen",
      kind: "action",
    });
  }
  if (mine.length > todo.length) {
    tasks.push({
      id: "training-waiting",
      area,
      title: "Unterweisung: Gespräch steht noch aus",
      short: "Gespräch steht noch aus",
      detail: "Danach können Sie unterschreiben.",
      href: "/unterweisungen",
      kind: "info",
    });
  }
  if (can(ctx, "training.instruct")) {
    const waiting = (await talkCandidates(db, ctx, now)).filter((r) => r.state === "talk").length;
    if (waiting > 0) {
      tasks.push({
        id: "training-talks",
        area,
        title: `${counted(waiting, "Gespräch", "Gespräche")} zur Unterweisung führen`,
        short: `${counted(waiting, "Gespräch", "Gespräche")} führen`,
        detail: "Quiz oder Lernpaket ist bestanden.",
        href: "/unterweisungen/gespraech",
        kind: "action",
      });
    }
    const questions = (await openInquiries(db, ctx)).length;
    if (questions > 0) {
      tasks.push({
        id: "training-questions",
        area,
        title: `${counted(questions, "Rückfrage", "Rückfragen")} zu Unterweisungen`,
        short: `${counted(questions, "Rückfrage", "Rückfragen")} beantworten`,
        href: "/unterweisungen/rueckfragen",
        kind: "action",
      });
    }
  }
  if (can(ctx, "training.view")) {
    const overdue = (await overview(db, ctx, now)).filter((r) => r.active && r.overdue).length;
    if (overdue > 0) {
      tasks.push({
        id: "training-overdue",
        area,
        title: `${counted(overdue, "Unterweisung", "Unterweisungen")} im Betrieb überfällig`,
        short: `${counted(overdue, "Unterweisung", "Unterweisungen")} im Betrieb überfällig`,
        href: "/unterweisungen/uebersicht",
        kind: can(ctx, "training.manage") ? "action" : "info",
      });
    }
  }
  return tasks;
}
