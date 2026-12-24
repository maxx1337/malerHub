import { Page } from "@/components/page";
import { cn } from "@/lib/utils";

/**
 * Ladezustand (Muster „Laden“, docs/qualitaet.md): Skelett in der Form des Ergebnisses, damit beim
 * Seitenwechsel sofort etwas zu sehen ist und nichts springt. Seiten nutzen es über `loading.tsx`
 * (Strukturtest `app/loading.test.ts`). Bei „weniger Bewegung“ ohne Pulsieren.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none", className)}
    />
  );
}

/** Form des Inhalts: Kartenliste, Tabelle (Rechner) mit Karten (Handy), Formular oder Detailseite. */
export type SkeletonShape = "list" | "table" | "form" | "detail";

function CardSkeleton() {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4 shadow-card">
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
    </div>
  );
}

/** Feste Schlüssel für Platzhalter (sie haben keine eigene Identität). */
const slots = (count: number) => ["a", "b", "c", "d", "e", "f", "g", "h"].slice(0, count);

function Cards({ count, className }: { count: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {slots(count).map((key) => (
        <CardSkeleton key={key} />
      ))}
    </div>
  );
}

export function TableSkeleton({
  rows = 8,
  columns = 5,
  visibility = "xl:block",
}: {
  rows?: number;
  columns?: number;
  visibility?: "xl:block" | "xl:@site-table:block";
}) {
  return (
    <div
      className={cn(
        "hidden overflow-hidden rounded-xl border border-line bg-surface shadow-card",
        visibility,
      )}
    >
      <div className="flex gap-6 border-b border-line bg-surface-2 px-4 py-4">
        {slots(columns).map((key) => (
          <Skeleton key={key} className="h-5 flex-1 bg-line" />
        ))}
      </div>
      {slots(rows).map((row, r) => (
        <div
          key={row}
          className={cn("flex gap-6 border-b border-line px-4 py-4", r % 2 === 1 && "bg-surface-2/60")}
        >
          {slots(columns).map((key) => (
            <Skeleton key={key} className="h-5 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ))}
      <Skeleton className="h-14 w-full rounded-xl" />
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-6 w-1/2" />
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-5/6" />
      <Skeleton className="h-48 w-full rounded-xl" />
      <Skeleton className="h-14 w-full rounded-xl" />
    </div>
  );
}

/**
 * Ganze Seite im Ladezustand, mit gleichem Rahmen, Titel und Zurück-Weg wie die fertige Seite.
 * `shell={false}` für Seiten ohne Rahmen (dann ohne Serverdaten, z. B. die Offline-Erfassung).
 */
export function PageSkeleton({
  title,
  subtitle,
  back,
  wide = false,
  shell = true,
  shape,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  wide?: boolean | "full";
  shell?: boolean;
  shape?: SkeletonShape;
  /** Eigene Platzhalter statt `shape`, wenn die Seite eine besondere Form hat (z. B. Team). */
  children?: React.ReactNode;
}) {
  return (
    <Page title={title} subtitle={subtitle} back={back} wide={wide} shell={shell}>
      <div role="status" aria-live="polite" className="flex flex-col gap-4">
        <span className="sr-only">Wird geladen …</span>
        {children}
        {shape === "list" && <Cards count={4} />}
        {shape === "table" && (
          <>
            <Skeleton className="h-12 w-full max-w-2xl rounded-xl" />
            <Cards count={4} className="xl:hidden" />
            <TableSkeleton />
          </>
        )}
        {shape === "form" && <FormSkeleton />}
        {shape === "detail" && <DetailSkeleton />}
      </div>
    </Page>
  );
}
