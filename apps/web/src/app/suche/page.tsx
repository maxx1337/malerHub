import { Building2, ChevronRight, LayoutGrid, Megaphone, MessageSquareWarning } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { IconTile } from "@/components/icon-tile";
import { Page } from "@/components/page";
import { Button, EmptyState } from "@/components/ui";
import { actionLink, card, cardList, cardRow } from "@/lib/card";
import { cn } from "@/lib/utils";
import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH, normalizeQuery } from "@/modules/search";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { navItems } from "@/server/nav";
import { searchAll } from "@/server/search";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Suchen – MalerHub" };

/** Icon je Treffergruppe (dekorativ, der Gruppenname steht darüber). */
const GROUP_ICONS: Record<string, typeof Building2> = {
  areas: LayoutGrid,
  sites: Building2,
  reports: MessageSquareWarning,
  announcements: Megaphone,
};

/**
 * Suche über alles, was die Person sehen darf (Bereiche, Baustellen, Meldungen, Aushänge). Die
 * Suchanfrage wird nicht gespeichert und nicht protokolliert. Am Rechner mit Strg+K oder „/“.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { ctx } = await requireUser();
  const raw = (await searchParams).q;
  const typed = typeof raw === "string" ? raw.slice(0, MAX_QUERY_LENGTH) : "";
  const query = normalizeQuery(typed);
  const [items, modules] = await Promise.all([navItems(ctx), tenantModules(ctx)]);
  const areas = items.filter((i) => i.href !== "/suche");
  const groups = query ? await searchAll(db(), ctx, modules, areas, query) : [];

  return (
    <Page title="Suchen" back={{ href: "/", label: "Start" }}>
      <search>
        <form method="get" className={cn(card, "flex flex-col gap-3 p-4 sm:flex-row sm:items-end")}>
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-lg font-semibold">Wonach suchen Sie?</span>
            <input
              name="q"
              type="search"
              defaultValue={typed}
              maxLength={MAX_QUERY_LENGTH}
              enterKeyHint="search"
              // biome-ignore lint/a11y/noAutofocus: eigene Suchseite, das Feld ist der einzige Zweck
              autoFocus={!query}
              className="min-h-14 w-full rounded-xl border border-line-strong bg-surface px-4 text-lg"
            />
          </label>
          <Button type="submit" className="sm:w-auto">
            Suchen
          </Button>
        </form>
      </search>
      <p className="text-base text-muted">
        Baustellen (Nummer, Name, Ort), Meldungen, Aushänge und Bereiche.
      </p>

      {typed.trim() !== "" && !query && (
        <p className="text-lg">Bitte mindestens {MIN_QUERY_LENGTH} Zeichen eingeben.</p>
      )}
      {query && groups.length === 0 && (
        <EmptyState title="Nichts gefunden">
          Andere Schreibweise oder einen kürzeren Begriff versuchen.
        </EmptyState>
      )}
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`treffer-${group.id}`} className="flex flex-col gap-3">
          <h2 id={`treffer-${group.id}`} className="text-xl font-bold">
            {group.title}
          </h2>
          <ul aria-label={group.title} className={cardList}>
            {group.hits.map((hit) => (
              <li key={hit.id}>
                <Link href={hit.href} className={cardRow}>
                  <IconTile icon={GROUP_ICONS[group.id] ?? LayoutGrid} tone="accent" />
                  <span className="flex min-w-0 flex-1 flex-col break-words">
                    <span className="text-lg font-semibold">{hit.title}</span>
                    {hit.detail && <span className="text-base text-muted">{hit.detail}</span>}
                  </span>
                  <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
          {group.more && (
            <Link href={group.more.href} className={actionLink}>
              {group.more.label}
            </Link>
          )}
        </section>
      ))}
    </Page>
  );
}
