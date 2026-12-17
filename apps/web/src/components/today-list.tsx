import { ChevronRight, CircleAlert, Info } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { TodayTask } from "@/modules/today";
import { Illustration } from "./illustration";
import { EmptyState } from "./ui";

/**
 * Liste „Heute“: jede Zeile führt direkt dorthin, wo die Aufgabe erledigt wird. Aufgaben mit
 * Ausrufezeichen und Akzent, Infos ruhig. Art steht zusätzlich im Text für Screenreader.
 */
export function TodayList({ tasks }: { tasks: TodayTask[] }) {
  if (tasks.length === 0) {
    return (
      <EmptyState
        title="Nichts zu tun"
        illustration={<Illustration name="empty-first-use" className="mx-auto h-auto w-full max-w-md" />}
      >
        Neue Aufgaben erscheinen hier, zum Beispiel wenn eine Meldung eingeht oder eine Kontrolle fällig ist.
      </EmptyState>
    );
  }
  return (
    <ul aria-label="Heute" className="flex flex-col gap-3">
      {tasks.map((task) => {
        const action = task.kind === "action";
        const Icon = action ? CircleAlert : Info;
        return (
          <li key={task.id}>
            <Link
              href={task.href}
              className={cn(
                "flex min-h-16 items-center gap-4 rounded-xl border-2 px-4 py-3 hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent",
                action ? "border-accent" : "border-line",
              )}
            >
              <Icon
                aria-hidden="true"
                className={cn("size-6 shrink-0", action ? "text-accent" : "text-muted")}
                strokeWidth={2}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="sr-only">{action ? "Aufgabe: " : "Info: "}</span>
                <span className="text-lg font-semibold">{task.title}</span>
                {task.detail && <span className="text-base text-muted">{task.detail}</span>}
              </span>
              <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-muted" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
