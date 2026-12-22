import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Tabelle für den Rechner im Büro (Muster „Datentabelle“, docs/qualitaet.md). Nur ab `xl` (1024 px) sichtbar:
 * Am Handy bleibt die Kartenliste der Seite, die Tabelle ist dort ausgeblendet (und damit auch für
 * Screenreader nicht vorhanden).
 *
 * Eingebaut: Zeilen abwechselnd hinterlegt und beim Überfahren hervorgehoben. Spaltenköpfe sind
 * `SortTh` (sortierbar); `Th` verlangt einen Grund, warum eine Spalte nicht sortierbar ist.
 * Die Zelle, die eine Zeile benennt (Person, Baustelle), ist `RowTh` (Zeilenkopf, bricht nicht um).
 * Unter 800 px Platz (Fenster ab 1024 px neben der Seitenleiste) rücken die Spalten enger zusammen; passt
 * es dann noch nicht, scrollt nur die Tabelle, nie die Seite. Strukturtest: `data-table.test.ts`.
 */
export function DataTable({ label, className, ...props }: ComponentProps<"table"> & { label: string }) {
  return (
    <div className="@container hidden overflow-x-auto rounded-xl border border-line bg-surface shadow-card xl:block">
      <table
        aria-label={label}
        className={cn(
          "w-full border-collapse text-left text-base",
          "[&_tbody_tr:nth-child(even)]:bg-surface-2/60 [&_tbody_tr]:hover:bg-accent-subtle",
          className,
        )}
        {...props}
      />
    </div>
  );
}

const headClass = "whitespace-nowrap border-b border-line bg-surface-2 font-semibold";

/**
 * Spaltenkopf ohne Sortierung. Nur, wenn die Spalte keine sinnvolle Ordnung hat (z. B. reine
 * Aktionsspalte); der Grund steht in `unsortable`, damit niemand die Sortierung einfach vergisst.
 */
export function Th({
  className,
  unsortable: _reason,
  ...props
}: ComponentProps<"th"> & { unsortable: string }) {
  return <th scope="col" className={cn(headClass, "px-3 py-3 @min-[800px]:px-4", className)} {...props} />;
}

/** Spaltenkopf mit Sortierlink. `direction` ist die aktuelle Richtung dieser Spalte (sonst `null`). */
export function SortTh({
  label,
  href,
  direction,
}: {
  label: string;
  href: string;
  direction: "asc" | "desc" | null;
}) {
  return (
    <th
      scope="col"
      aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined}
      className={headClass}
    >
      <Link
        href={href}
        className="flex min-h-12 items-center gap-1 px-3 hover:bg-line focus-visible:outline-3 focus-visible:outline-accent @min-[800px]:px-4"
      >
        {label}
        <span aria-hidden="true" className={direction ? "text-fg" : "text-muted"}>
          {direction === "asc" ? "▲" : direction === "desc" ? "▼" : "↕"}
        </span>
      </Link>
    </th>
  );
}

const cellClass = "border-b border-line px-3 py-3 align-top @min-[800px]:px-4";

export function Td({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn(cellClass, className)} {...props} />;
}

/**
 * Erste Zelle einer Zeile, die sie benennt (Person, Baustelle): Zeilenkopf für Screenreader
 * (`scope="row"`, WCAG 1.3.1) und ohne Umbruch, damit Namen auf dem Rechner einzeilig bleiben.
 * Bei Platzmangel scrollt die Tabelle waagerecht (`DataTable`).
 */
export function RowTh({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="row"
      className={cn(cellClass, "whitespace-nowrap text-left font-semibold", className)}
      {...props}
    />
  );
}
