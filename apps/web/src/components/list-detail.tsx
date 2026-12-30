import { MousePointerClick } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { BackLink } from "./back-link";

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

/** Nur in der Liste sichtbar: verschwindet unter 800 px, solange ein Detail offen ist (Filter, Reiter). */
export const hiddenBesideDetail = "@max-[800px]:hidden";

/**
 * Liste mit Detail in einem `ContainerQuery`: ab 800 px nebeneinander, darunter ist das Detail ein eigener
 * Bildschirm mit Zurück-Link. Die Auswahl steht in der Adresse (`?m=…`), damit Neuladen, Zurück und
 * direkte Links funktionieren. Ohne Auswahl steht rechts `placeholder`: nichts automatisch wählen, sonst
 * wechselt die Ansicht, sobald sich die Liste ändert.
 */
export function ListDetail({
  list,
  detail,
  detailLabel,
  placeholder,
  back,
}: {
  list: React.ReactNode;
  /** `null` oder `undefined`: nichts gewählt. */
  detail: React.ReactNode;
  detailLabel: string;
  placeholder: string;
  back: { href: string; label: string };
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-6 @min-[800px]:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
      {/* Lange Listen scrollen neben dem Detail für sich, die gewählte Zeile holt `RevealRow` ins Bild. */}
      <div
        data-list-scroll=""
        className={cn(
          "min-w-0 @min-[800px]:sticky @min-[800px]:top-4 @min-[800px]:max-h-[calc(100dvh-6.5rem)] @min-[800px]:overflow-y-auto xl:@min-[800px]:max-h-[calc(100dvh-2rem)]",
          detail && hiddenBesideDetail,
        )}
      >
        {list}
      </div>
      <section
        aria-label={detailLabel}
        className={cn("flex min-w-0 flex-col gap-3", !detail && hiddenBesideDetail)}
      >
        {detail ? (
          <>
            <div className="@min-[800px]:hidden">
              <BackLink href={back.href}>{back.label}</BackLink>
            </div>
            {detail}
          </>
        ) : (
          <p className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong p-6 text-center text-base text-muted">
            <MousePointerClick aria-hidden="true" className="size-6" />
            {placeholder}
          </p>
        )}
      </section>
    </div>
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
