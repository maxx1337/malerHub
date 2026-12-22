import Link from "next/link";
import { cn } from "@/lib/utils";

export interface FilterTab {
  id: string;
  label: string;
  href: string;
  /** Anzahl hinter dem Namen. Weglassen, solange sie nicht bekannt ist (nie eine falsche 0). */
  count?: number;
}

/**
 * Statusnavigation über einer Liste, z. B. „Offen (6) | In Arbeit | Erledigt“ (docs/design.md). Echte
 * Links: der Filter steht in der Adresse, Neuladen und Zurück funktionieren. Reicht die Breite nicht,
 * brechen die Einträge um; es wird nichts abgeschnitten und nicht seitlich gescrollt.
 */
export function FilterTabs({ label, items, active }: { label: string; items: FilterTab[]; active: string }) {
  return (
    <nav aria-label={label} className="border-b border-line">
      <ul className="-mb-px flex flex-wrap gap-x-2">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center rounded-t-lg border-b-3 px-3 text-lg focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-accent",
                  current
                    ? "border-accent font-bold text-accent"
                    : "border-transparent font-semibold text-muted hover:border-line-strong hover:text-fg",
                )}
              >
                {item.label}
                {item.count !== undefined && <span className="tabular-nums">&nbsp;({item.count})</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
