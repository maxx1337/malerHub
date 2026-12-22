import { CircleAlert, CircleCheck, CircleMinus, LoaderCircle, TriangleAlert } from "lucide-react";
import { BackLink } from "@/components/back-link";
import { cn } from "@/lib/utils";
import type { Health } from "@/server/operator-health";

/*
 * Bausteine der Betreiber-Konsole (ADR 0033). Desktop zuerst, am Handy eine Spalte.
 * Status immer mit Icon und Text, nie nur Farbe (docs/design.md).
 */

const HEALTH = {
  ok: { className: "bg-success-subtle text-success", Icon: CircleCheck },
  running: { className: "bg-accent-subtle text-accent", Icon: LoaderCircle },
  warning: { className: "bg-warning-subtle text-warning", Icon: TriangleAlert },
  error: { className: "bg-danger-subtle text-danger", Icon: CircleAlert },
  off: { className: "bg-surface-2 text-muted", Icon: CircleMinus },
} as const;

export function StatusBadge({ health, children }: { health: Health; children: React.ReactNode }) {
  const { className, Icon } = HEALTH[health];
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-lg [overflow-wrap:anywhere] md:whitespace-nowrap px-2 py-1 text-base font-semibold",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={2.5} />
      {children}
    </span>
  );
}

/** Seitenkopf der Konsole: Titel, Stand, optional Aktionen und Zurück-Weg (Detailseiten). */
export function OperatorPage({
  title,
  description,
  actions,
  back,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      {back && <BackLink href={back.href}>{back.label}</BackLink>}
      <div className={cn("flex flex-wrap items-end justify-between gap-3", back && "-mt-4")}>
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          {description && <p className="text-base text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** Abschnitt mit Überschrift; `id` für Sprungziele aus der Übersicht. */
export function Panel({
  title,
  id,
  aside,
  className,
  children,
}: {
  title: string;
  id?: string;
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const headingId = id ? `${id}-titel` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        "flex scroll-mt-6 flex-col gap-3 rounded-xl border-2 border-line bg-surface p-4",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-2xl font-bold">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const TZ = "Europe/Berlin";
const dayKey = (d: Date) => d.toLocaleDateString("de-DE", { timeZone: TZ });

/** Uhrzeit, an anderen Tagen mit Datum. */
export function formatTime(date: Date | null, now: Date): string {
  if (!date) return "–";
  const time = date.toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  if (dayKey(date) === dayKey(now)) return time;
  const day = date.toLocaleDateString("de-DE", { timeZone: TZ, day: "2-digit", month: "2-digit" });
  return `${day} ${time}`;
}

/** „vor 12 Min.“, „vor 3 Std.“, „vor 2 Tagen“. */
export function formatAgo(date: Date | null, now: Date): string {
  if (!date) return "noch nie";
  const minutes = Math.max(0, Math.round((now.getTime() - date.getTime()) / 60_000));
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `vor ${minutes} Min.`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `vor ${hours} Std.`;
  return `vor ${Math.round(hours / 24)} Tagen`;
}

export function formatStand(now: Date): string {
  return `Stand ${now.toLocaleString("de-DE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })} Uhr`;
}

const number = new Intl.NumberFormat("de-DE");
export const formatNumber = (n: number) => number.format(n);
