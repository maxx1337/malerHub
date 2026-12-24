import {
  ChevronRight,
  CircleAlert,
  FileText,
  GraduationCap,
  IdCard,
  Info,
  Megaphone,
  MessageSquareWarning,
  Pin,
} from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { KindTile } from "@/modules/reports/components/kind-tile";
import type { TodayArea, TodayEntry, TodayTask } from "@/modules/today";
import { IconTile } from "./icon-tile";
import { Illustration } from "./illustration";
import { EmptyState } from "./ui";

const card = "flex min-w-0 flex-col rounded-xl border border-line bg-surface p-2 shadow-card";
const row =
  "flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-accent";
const Arrow = () => <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-muted" />;

/** Aufgabe als eine Zeile. Ob Aufgabe oder Info, steht für Screenreader auch im Text. */
function TaskRow({ task }: { task: TodayTask }) {
  const action = task.kind === "action";
  const Icon = action ? CircleAlert : Info;
  return (
    <Link href={task.href} className={row}>
      <span className="flex w-12 shrink-0 justify-center">
        <Icon aria-hidden="true" className={cn("size-6", action ? "text-accent" : "text-muted")} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="sr-only">{action ? "Aufgabe: " : "Info: "}</span>
        <span className="text-lg leading-snug font-semibold">{task.short ?? task.title}</span>
        {task.detail && <span className="text-base text-muted">{task.detail}</span>}
      </span>
      <Arrow />
    </Link>
  );
}

function EntryRow({ entry }: { entry: TodayEntry }) {
  return (
    <Link href={entry.href} className={row}>
      {entry.report ? (
        <KindTile kind={entry.report} />
      ) : (
        <span className="flex w-12 shrink-0 justify-center text-muted">
          {entry.pinned ? (
            <Pin aria-hidden="true" className="size-6 text-accent" />
          ) : (
            <FileText aria-hidden="true" className="size-6" />
          )}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-lg leading-snug font-semibold wrap-anywhere">{entry.title}</span>
        {entry.detail && <span className="text-base text-muted wrap-anywhere">{entry.detail}</span>}
        {entry.pinned && <span className="text-base text-accent">Angeheftet</span>}
      </span>
      <Arrow />
    </Link>
  );
}

/** Bereich mit Anzahl und Vorschau (Meldungen, Aushänge): die Überschrift öffnet die Übersicht. */
function PreviewArea({ title, icon, task }: { title: string; icon: typeof Info; task: TodayTask }) {
  return (
    <>
      <h2>
        <Link href={task.href} className={row}>
          <IconTile icon={icon} tone="accent" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-xl leading-snug font-bold">{title}</span>{" "}
            <span className="text-base font-semibold">{task.title}</span>{" "}
            {task.detail && <span className="text-base font-normal text-muted">{task.detail}</span>}
          </span>
          <Arrow />
        </Link>
      </h2>
      {task.entries && task.entries.length > 0 && (
        <ul className="mt-2 flex flex-col border-t border-line pt-2" aria-label={`${title} (Vorschau)`}>
          {task.entries.map((entry) => (
            <li key={entry.id}>
              <EntryRow entry={entry} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Bereich mit getrennten Zeilen (Führerscheinkontrolle, Unterweisungen). */
function TaskArea({ title, icon, tasks }: { title: string; icon: typeof Info; tasks: TodayTask[] }) {
  return (
    <>
      <div className="flex min-h-14 items-center gap-3 px-2 py-2">
        <IconTile icon={icon} tone="accent" />
        <h2 className="min-w-0 text-xl leading-snug font-bold hyphens-auto">{title}</h2>
      </div>
      <ul className="mt-2 flex flex-col border-t border-line pt-2" aria-label={title}>
        {tasks.map((task) => (
          <li key={task.id}>
            <TaskRow task={task} />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Bereiche auf „Heute“ (docs/design.md): nur, wo gerade etwas ansteht. Meldungen und Aushänge mit
 * Vorschau echter Einträge, Führerscheinkontrolle und Unterweisungen (volle Breite) mit getrennten Zeilen. Ab 768 px zweispaltig:
 * Meldungen breit, darunter die beiden anderen; ab 1024 px Meldungen neben Führerscheinkontrolle.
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
  const of = (area: TodayArea) => tasks.filter((t) => t.area === area);
  const [imports, license, training] = [of("imports"), of("license"), of("training")];
  const [reports] = of("reports");
  const [news] = of("announcements");
  const hasLicense = license.length > 0;
  const hasTraining = training.length > 0;
  return (
    <ul aria-label="Heute" className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {imports.map((task) => (
        <li key={task.id} className={cn(card, "md:col-span-2")}>
          <TaskRow task={task} />
        </li>
      ))}
      {reports && (
        <li className={cn(card, "md:col-span-2", hasLicense && "xl:col-span-1")}>
          <PreviewArea title="Meldungen" icon={MessageSquareWarning} task={reports} />
        </li>
      )}
      {hasLicense && (
        <li className={cn(card, !news && "md:col-span-2", !news && reports && "xl:col-span-1")}>
          <TaskArea title="Führerscheinkontrolle" icon={IdCard} tasks={license} />
        </li>
      )}
      {hasTraining && (
        <li className={cn(card, "md:col-span-2")}>
          <TaskArea title="Unterweisungen" icon={GraduationCap} tasks={training} />
        </li>
      )}
      {news && (
        <li className={cn(card, !hasLicense && "md:col-span-2", reports && "xl:col-span-2")}>
          <PreviewArea title="Aushänge" icon={Megaphone} task={news} />
        </li>
      )}
    </ul>
  );
}
