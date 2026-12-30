"use client";
import { Activity, Building2, CalendarClock, House, type LucideIcon, RefreshCw } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/provider", label: "Übersicht", icon: House },
  { href: "/provider/tenants", label: "Betriebe", icon: Building2 },
  { href: "/provider/jobs", label: "Jobs und Zeitpläne", icon: CalendarClock },
  { href: "/provider/sync", label: "Sync-Läufe", icon: RefreshCw },
  { href: "/provider/system", label: "System", icon: Activity },
];

const isActive = (pathname: string, href: string) =>
  href === "/provider" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

/** Navigation der Provider-Konsole: Seitenleiste ab Tablet, waagerechte Leiste am Handy. */
export function OperatorNav({ orientation }: { orientation: "vertical" | "horizontal" }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Provider">
      <ul className={cn("flex gap-1", orientation === "vertical" ? "flex-col" : "overflow-x-auto pb-1")}>
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center gap-3 rounded-xl px-3 text-lg font-semibold",
                  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  active ? "bg-accent text-on-accent" : "text-fg hover:bg-line",
                  orientation === "horizontal" && "whitespace-nowrap",
                )}
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={2} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
