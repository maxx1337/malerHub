"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Links der Seitenleiste mit Hervorhebung der aktuellen Seite. */
export function SidebarLinks({ items }: { items: { href: string; label: string; match?: string }[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const base = item.match ?? item.href;
        const active = pathname === base || pathname.startsWith(`${base}/`);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-12 items-center rounded-lg px-4 text-base font-semibold",
                active ? "bg-sky-800 text-white" : "text-neutral-900 hover:bg-neutral-200",
              )}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
