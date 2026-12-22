import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Große Touch-Ziele (mind. 56 px hoch), gut lesbar auf der Baustelle. */
const base =
  "inline-flex w-full items-center justify-center gap-2 font-semibold " +
  "transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60";

const sizes = {
  default: "min-h-14 rounded-xl px-5 text-lg",
  /** Dichte Listen und Seitenkopf (Team): 48 px, Text darf umbrechen. */
  compact: "min-h-12 rounded-lg px-4 py-2 text-base leading-snug",
} as const;

const variants = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-hover",
  secondary: "border border-line-strong bg-surface text-fg hover:bg-surface-2",
  /** Ruhige Aktion in einer Liste: feiner Rand, Schrift in Akzentfarbe. */
  outline: "border border-line-strong bg-surface text-accent hover:bg-surface-2",
  /** Hervorgehobene Aktion in einer Liste, ohne die Hauptaktion der Seite zu übertönen. */
  tonal: "border border-accent/25 bg-accent-subtle text-accent hover:border-accent",
  danger: "border border-danger/60 bg-surface text-danger hover:bg-danger-subtle",
} as const;

export function Button({
  variant = "primary",
  size = "default",
  busy = false,
  className,
  onClick,
  ...props
}: ComponentProps<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  /** Aktion läuft: weitere Klicks (auch Absenden) sind gesperrt, der Fokus bleibt auf dem Knopf. */
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(base, sizes[size], variants[variant], className)}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? (e) => e.preventDefault() : onClick}
      {...props}
    />
  );
}

export function LinkButton({
  variant = "primary",
  size = "default",
  className,
  ...props
}: ComponentProps<"a"> & { variant?: keyof typeof variants; size?: keyof typeof sizes }) {
  return <a className={cn(base, sizes[size], variants[variant], className)} {...props} />;
}

const tones = {
  info: { box: "bg-accent-subtle text-fg", icon: "text-accent", Icon: Info },
  warning: { box: "bg-warning-subtle text-fg", icon: "text-warning", Icon: TriangleAlert },
  error: { box: "bg-danger-subtle text-fg", icon: "text-danger", Icon: CircleAlert },
  success: { box: "bg-success-subtle text-fg", icon: "text-success", Icon: CircleCheck },
} as const;

/** Hinweis mit Icon und Text (Status nie nur über Farbe). Fläche statt Rahmen, ruhig. */
export function Notice({
  tone = "info",
  children,
}: {
  tone?: keyof typeof tones;
  children: React.ReactNode;
}) {
  const t = tones[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-3 rounded-xl p-4", t.box)}>
      <t.Icon aria-hidden="true" className={cn("mt-0.5 size-6 shrink-0", t.icon)} strokeWidth={2} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Leerer Zustand: warum leer, wie es sich füllt, höchstens eine Aktion. Ein Bild (`illustration`,
 * dekorativ) nur beim leeren Start bei erster Nutzung, nie in Listen (Anti-Einheitslook, docs/design.md).
 */
export function EmptyState({
  title,
  children,
  action,
  illustration,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  illustration?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-line-strong bg-surface p-6">
      {illustration && <div className="mb-2 w-full">{illustration}</div>}
      <p className="text-xl font-semibold">{title}</p>
      {children && <div className="text-muted">{children}</div>}
      {action && <div className="mt-2 w-full sm:w-auto">{action}</div>}
    </div>
  );
}
