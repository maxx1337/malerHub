import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Bausteine für Tablet quer und Desktop (docs/design.md, Layout-Stufen). Sie reagieren auf die Breite
 * des Containers, nicht des Bildschirms: ab 800 px Containerbreite stehen zwei Spalten nebeneinander,
 * darunter bleibt es bei einer Spalte. Der Container ist `ContainerQuery`.
 */

/** Hüllelement, an dem die `@min-[800px]:`-Klassen der Bausteine hängen. */
export function ContainerQuery({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("@container", className)} {...props} />;
}

/**
 * Liste aus Karten mit eigenem Inhalt (Aktionen, Formulare): eine Spalte, ab 800 px zwei Spalten.
 * Gehört in einen `ContainerQuery`; `items-start`, damit aufgeklappte Karten ihre Nachbarn nicht dehnen.
 */
export const cardGrid = "grid grid-cols-1 items-start gap-3 @min-[800px]:grid-cols-2";

/**
 * Liste mit Detail: links die Auswahl, rechts der gewählte Eintrag. Nur ab 800 px Containerbreite
 * sichtbar. Darunter zeigt die Seite ihre gewöhnliche Liste (`mobile`), ein Tipp öffnet dort die
 * Detailroute. Die Auswahl steht in der Adresse (`?m=…`), damit Neuladen und Zurück funktionieren.
 */
export function ListDetail({
  mobile,
  listLabel,
  list,
  detailLabel,
  detail,
}: {
  /** Handy und schmales Tablet: gewöhnliche Liste. */
  mobile: React.ReactNode;
  listLabel: string;
  list: React.ReactNode;
  detailLabel: string;
  detail: React.ReactNode;
}) {
  return (
    <ContainerQuery>
      <div className="@min-[800px]:hidden">{mobile}</div>
      <div className="hidden items-start gap-6 @min-[800px]:grid @min-[800px]:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
        <nav
          aria-label={listLabel}
          className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto xl:top-4 xl:max-h-[calc(100dvh-2rem)]"
        >
          <ul className="flex flex-col gap-2">{list}</ul>
        </nav>
        <section aria-label={detailLabel} className="min-w-0">
          {detail}
        </section>
      </div>
    </ContainerQuery>
  );
}

/** Eintrag der Auswahlliste: Link, der die Auswahl setzt; die gewählte Zeile trägt `aria-current`. */
export function ListRow({
  href,
  selected,
  children,
}: {
  href: string;
  selected: boolean;
  children: React.ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex min-h-14 flex-col gap-1 rounded-xl border p-3 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent",
          selected
            ? "border-accent bg-accent-subtle"
            : "border-line bg-surface shadow-card hover:bg-surface-2",
        )}
      >
        {children}
      </Link>
    </li>
  );
}
