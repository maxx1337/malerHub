import Link from "next/link";

/** Großer Navigations-Eintrag (Touch-Ziel mind. 56 px). */
export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex min-h-14 items-center rounded-xl border-2 border-neutral-300 px-5 text-lg font-semibold hover:bg-neutral-100"
    >
      {children}
    </Link>
  );
}
