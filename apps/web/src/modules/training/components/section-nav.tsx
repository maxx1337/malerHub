import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import Link from "next/link";
import { focusRing } from "@/lib/card";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { id: "meine", label: "Meine", href: "/unterweisungen", permission: null },
  {
    id: "uebersicht",
    label: "Übersicht",
    href: "/unterweisungen/uebersicht",
    permission: "training.view",
  },
  {
    id: "gespraech",
    label: "Gespräche",
    href: "/unterweisungen/gespraech",
    permission: "training.instruct",
  },
  {
    id: "rueckfragen",
    label: "Rückfragen",
    href: "/unterweisungen/rueckfragen",
    permission: "training.instruct",
  },
  { id: "themen", label: "Themen", href: "/unterweisungen/themen", permission: "training.manage" },
] as const;

/** Bereiche der Unterweisungen, je nach Recht. Wer nur eigene hat, sieht keine Leiste. */
export function SectionNav({
  ctx,
  active,
}: {
  ctx: Pick<TenantContext, "role" | "grants">;
  active: (typeof SECTIONS)[number]["id"];
}) {
  const items = SECTIONS.filter((s) => s.permission === null || can(ctx, s.permission));
  if (items.length < 2) return null;
  return (
    <nav aria-label="Bereiche der Unterweisungen">
      <ul className="flex flex-wrap gap-2">
        {items.map((s) => (
          <li key={s.id}>
            <Link
              href={s.href}
              aria-current={s.id === active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-12 items-center rounded-lg border px-4 text-base font-semibold",
                focusRing,
                s.id === active
                  ? "border-accent bg-accent-subtle text-accent"
                  : "border-line-strong bg-surface text-fg hover:bg-surface-2",
              )}
            >
              {s.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
