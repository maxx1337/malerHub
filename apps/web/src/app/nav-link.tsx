import Link from "next/link";

/** Großer Navigations-Eintrag (Touch-Ziel mind. 56 px), Pfeil zeigt: führt weiter. */
export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex min-h-14 items-center justify-between gap-3 rounded-xl border-2 border-line-strong px-5 py-3 text-lg font-semibold hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span>{children}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-6 shrink-0 text-muted"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      >
        <path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
  );
}
