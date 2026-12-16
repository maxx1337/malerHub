import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Tabelle für den Rechner im Büro. Nur ab `lg` sichtbar: Am Handy bleibt die Kartenliste der Seite,
 * die Tabelle ist dort ausgeblendet (und damit auch für Screenreader nicht vorhanden).
 */
export function DataTable({ label, className, ...props }: ComponentProps<"table"> & { label: string }) {
  return (
    <div className="hidden overflow-x-auto rounded-xl border-2 border-neutral-200 lg:block">
      <table
        aria-label={label}
        className={cn("w-full border-collapse text-left text-base", className)}
        {...props}
      />
    </div>
  );
}

export function Th({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap border-b-2 border-neutral-200 bg-neutral-50 px-4 py-3 font-semibold",
        className,
      )}
      {...props}
    />
  );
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
      className="whitespace-nowrap border-b-2 border-neutral-200 bg-neutral-50 font-semibold"
    >
      <Link
        href={href}
        className="flex min-h-12 items-center gap-1 px-4 hover:bg-neutral-100 focus-visible:outline-3 focus-visible:outline-sky-700"
      >
        {label}
        <span aria-hidden="true" className="text-neutral-600">
          {direction === "asc" ? "▲" : direction === "desc" ? "▼" : ""}
        </span>
      </Link>
    </th>
  );
}

export function Td({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("border-b border-neutral-200 px-4 py-3 align-top", className)} {...props} />;
}
