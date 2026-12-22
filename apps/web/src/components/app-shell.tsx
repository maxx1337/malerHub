"use client";
import { Drawer } from "@base-ui/react/drawer";
import {
  Building2,
  CircleHelp,
  Ellipsis,
  FileDown,
  History,
  House,
  IdCard,
  KeyRound,
  type LucideIcon,
  Megaphone,
  Menu,
  MessageSquareWarning,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Smartphone,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export interface ShellItem {
  href: string;
  /** Text in Seitenleiste und „Mehr“. */
  label: string;
  /** Pfad, unter dem der Eintrag als aktuelle Seite gilt (Standard: `href`). */
  match?: string;
}

/** Icon und sehr kurzer Text (Bottom-Navigation, Rail) je Bereich. Unbekannte Bereiche: Punkte. */
const META: { prefix: string; icon: LucideIcon; tab: string; phoneTab?: string }[] = [
  { prefix: "/baustellen", icon: Building2, tab: "Baustellen" },
  { prefix: "/meldungen", icon: MessageSquareWarning, tab: "Meldungen" },
  { prefix: "/fuehrerschein", icon: IdCard, tab: "Führerschein", phoneTab: "Führersch." },
  { prefix: "/aushaenge", icon: Megaphone, tab: "Aushänge" },
  { prefix: "/team", icon: Users, tab: "Team" },
  { prefix: "/verwaltung/importe", icon: FileDown, tab: "Importe" },
  { prefix: "/verwaltung/protokoll", icon: History, tab: "Protokoll" },
  { prefix: "/verwaltung/rechte", icon: KeyRound, tab: "Rechte" },
  { prefix: "/suche", icon: Search, tab: "Suchen" },
  { prefix: "/hilfe", icon: CircleHelp, tab: "Hilfe" },
  { prefix: "/konto", icon: UserRound, tab: "Konto" },
  { prefix: "/geraet", icon: Smartphone, tab: "Gerät" },
];
const START = { href: "/", label: "Start", match: "/" };

function meta(item: ShellItem): { icon: LucideIcon; tab: string; phoneTab?: string } {
  if (item.href === "/") return { icon: House, tab: "Start" };
  const base = item.match ?? item.href;
  return (
    META.find((m) => base === m.prefix || base.startsWith(`${m.prefix}/`)) ?? {
      icon: Ellipsis,
      tab: item.label,
    }
  );
}

function isActive(pathname: string, item: ShellItem): boolean {
  const base = item.match ?? item.href;
  if (base === "/") return pathname === "/";
  return pathname === base || pathname.startsWith(`${base}/`);
}

/** Ziele in der Bottom-Navigation neben „Mehr“. */
const MAX_TABS = 4;

/**
 * App-Rahmen in drei Stufen (docs/design.md), gesteuert nur über CSS-Breakpoints:
 * Handy: nur die Bottom-Navigation (Daumenzone). „Mehr“ ist immer da und zeigt als Bottom-Sheet Namen,
 * übrige Bereiche und Abmelden. Tablet: obere Leiste mit Menü (alle Bereiche, Abmelden) und Namen.
 * Desktop (ab 1280 px): Sidebar,
 * einklappbar zur Rail (Cookie, damit der Server gleich richtig rendert). Feste Leisten halten Abstand zu Notch und Home-Indikator.
 */
export function AppShell({
  items,
  displayName,
  collapsed: initialCollapsed,
  footer,
  children,
}: {
  items: ShellItem[];
  displayName: string;
  collapsed: boolean;
  /** Unten in Sidebar und „Mehr“ (Abmelden). */
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  useSearchShortcut(pathname);
  const all = [START, ...items];
  // „Mehr“ steht immer da: am Handy gibt es Namen und Abmelden nur dort.
  const tabs = all.slice(0, MAX_TABS);
  const more = all.slice(MAX_TABS);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    // biome-ignore lint/suspicious/noDocumentCookie: einfaches UI-Cookie ohne Personenbezug, ein Jahr
    document.cookie = `sidebar=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <div className="flex min-h-dvh flex-col xl:flex-row" data-sidebar={collapsed ? "collapsed" : "open"}>
      {/* Nur Tablet: klebt oben. `z-5`: unter dem Offline- und Update-Hinweis aus `PwaClient` (`z-10`). */}
      <header className="sticky top-0 z-5 hidden border-b border-line bg-surface-2 pt-[env(safe-area-inset-top)] md:block xl:hidden">
        <div className="flex h-16 items-center gap-2 pr-[max(1.5rem,env(safe-area-inset-right))] pl-[max(0.875rem,env(safe-area-inset-left))]">
          <MenuDrawer items={all} pathname={pathname} displayName={displayName} footer={footer} />
          <p className="text-xl font-bold tracking-tight">MalerHub</p>
          <p className="ml-auto min-w-0 truncate text-base text-muted">{displayName}</p>
        </div>
      </header>
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col gap-2 border-r border-line bg-surface-2 py-4 xl:flex",
          "w-26 px-2 pt-[max(1rem,env(safe-area-inset-top))] pl-[max(0.5rem,env(safe-area-inset-left))]",
          !collapsed && "xl:w-58 xl:px-2",
        )}
      >
        <div
          className={cn(
            "flex items-center justify-center gap-2 px-1 pb-2",
            !collapsed && "xl:justify-between xl:px-2",
          )}
        >
          <div className={cn("hidden min-w-0", !collapsed && "xl:block")}>
            <p className="text-xl font-bold">MalerHub</p>
            <p className="truncate text-base text-muted">{displayName}</p>
          </div>
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? "Seitenleiste ausklappen" : "Seitenleiste einklappen"}
            aria-expanded={!collapsed}
            className="hidden size-11 items-center justify-center rounded-lg text-muted hover:bg-line focus-visible:outline-3 focus-visible:outline-accent xl:flex"
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" className="size-6" />
            ) : (
              <PanelLeftClose aria-hidden="true" className="size-6" />
            )}
          </button>
        </div>
        {/* Nur die Bereiche scrollen, „Abmelden“ bleibt unten sichtbar. */}
        <nav aria-label="Bereiche" className="-m-1 min-h-0 flex-1 overflow-y-auto p-1">
          <ul className="flex flex-col gap-1">
            {all.map((item) => {
              const { icon: Icon, tab } = meta(item);
              const active = isActive(pathname, item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    aria-keyshortcuts={item.href === SEARCH_HREF ? "Control+K" : undefined}
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-semibold focus-visible:outline-3 focus-visible:outline-accent",
                      !collapsed &&
                        "xl:min-h-12 xl:flex-row xl:justify-start xl:gap-2.5 xl:px-3 xl:text-[0.9375rem]",
                      active ? "bg-accent text-on-accent" : "text-fg hover:bg-line",
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn("size-6 shrink-0", !collapsed && "xl:size-5")}
                      strokeWidth={2}
                    />
                    <span className={cn("max-w-full truncate", !collapsed && "xl:hidden")}>{tab}</span>
                    <span className={cn("hidden truncate", !collapsed && "xl:inline")}>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className={cn("hidden shrink-0", !collapsed && "xl:block")}>{footer}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </div>

      <nav
        aria-label="Hauptnavigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
      >
        <ul className="flex">
          {tabs.map((item) => {
            const { icon: Icon, tab, phoneTab } = meta(item);
            const active = isActive(pathname, item);
            return (
              <li key={item.href} className="min-w-0 flex-1">
                <Link
                  href={item.href}
                  // Abgekürzter Text: vorgelesen wird der volle Name.
                  aria-label={phoneTab ? item.label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(tabClass, active ? "font-bold text-accent" : "text-muted")}
                >
                  <span
                    className={cn(
                      "flex h-8 w-14 items-center justify-center rounded-full",
                      active && "bg-accent-subtle",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-6" strokeWidth={active ? 2.5 : 2} />
                  </span>
                  <span className="max-w-full truncate">{phoneTab ?? tab}</span>
                </Link>
              </li>
            );
          })}
          <li className="min-w-0 flex-1">
            <MoreSheet items={more} pathname={pathname} displayName={displayName} footer={footer} />
          </li>
        </ul>
      </nav>
    </div>
  );
}

/** Menü der oberen Leiste (Tablet): alle Bereiche wie in der Sidebar, unten Abmelden. */
function MenuDrawer({
  items,
  pathname,
  displayName,
  footer,
}: {
  items: ShellItem[];
  pathname: string;
  displayName: string;
  footer: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="left">
      <Drawer.Trigger
        aria-label="Menü öffnen"
        className="flex size-12 shrink-0 items-center justify-center rounded-lg hover:bg-line focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-accent"
      >
        <Menu aria-hidden="true" className="size-6" />
      </Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-30 min-h-dvh bg-black opacity-[calc(0.4*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[240ms] data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0 motion-reduce:transition-none" />
        <Drawer.Viewport className="fixed inset-0 z-30 flex justify-start">
          <Drawer.Popup className="flex h-dvh w-72 max-w-[85vw] flex-col gap-3 bg-surface-2 pt-[max(1rem,env(safe-area-inset-top))] pr-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] shadow-float outline-none [transform:translateX(var(--drawer-swipe-movement-x))] transition-transform duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:[transform:translateX(-100%)] data-starting-style:[transform:translateX(-100%)] data-swiping:select-none motion-reduce:transition-none">
            <div className="flex items-start justify-between gap-2 pl-2">
              <div className="min-w-0">
                <Drawer.Title className="text-xl font-bold">MalerHub</Drawer.Title>
                <p className="truncate text-base text-muted">{displayName}</p>
              </div>
              <Drawer.Close
                aria-label="Menü schließen"
                className="flex size-12 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-line focus-visible:outline-3 focus-visible:outline-accent"
              >
                <X aria-hidden="true" className="size-6" />
              </Drawer.Close>
            </div>
            <nav aria-label="Bereiche" className="-m-1 min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
              <ul className="flex flex-col gap-1">
                {items.map((item) => {
                  const { icon: Icon } = meta(item);
                  const active = isActive(pathname, item);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-semibold focus-visible:outline-3 focus-visible:outline-accent",
                          active ? "bg-accent text-on-accent" : "hover:bg-line",
                        )}
                      >
                        <Icon aria-hidden="true" className="size-6 shrink-0" />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="shrink-0">{footer}</div>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

const SEARCH_HREF = "/suche";

/** Ziel der Bottom-Navigation (mindestens 64 px hoch). */
const tabClass =
  "flex min-h-16 flex-col items-center justify-center gap-1 text-[min(0.75rem,3.5vw)] font-semibold focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-accent";

/** Tastatur am Rechner: Strg+K (Mac: Cmd+K) oder „/“ (außerhalb von Eingabefeldern) öffnet die Suche. */
function useSearchShortcut(pathname: string) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
      const combo = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k";
      if (!combo && !(e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) return;
      e.preventDefault();
      const field = document.querySelector<HTMLInputElement>('input[name="q"][type="search"]');
      if (pathname === SEARCH_HREF && field) {
        field.focus();
        field.select();
      } else {
        router.push(SEARCH_HREF);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname, router]);
}

function MoreSheet({
  items,
  pathname,
  displayName,
  footer,
}: {
  items: ShellItem[];
  pathname: string;
  displayName: string;
  footer: React.ReactNode;
}) {
  const active = items.some((i) => isActive(pathname, i));
  const [open, setOpen] = useState(false);
  return (
    <Drawer.Root open={open} onOpenChange={setOpen}>
      <Drawer.Trigger className={cn(tabClass, "w-full", active ? "font-bold text-accent" : "text-muted")}>
        <span
          className={cn(
            "flex h-8 w-14 items-center justify-center rounded-full",
            active && "bg-accent-subtle",
          )}
        >
          <Ellipsis aria-hidden="true" className="size-6" />
        </span>
        Mehr
      </Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-30 min-h-dvh bg-black opacity-[calc(0.4*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[240ms] data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0 motion-reduce:transition-none" />
        <Drawer.Viewport className="fixed inset-0 z-30 flex items-end justify-center">
          <Drawer.Popup className="max-h-[85svh] w-full overflow-y-auto overscroll-contain rounded-t-xl bg-surface px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-float outline-none [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)] data-swiping:select-none motion-reduce:transition-none">
            <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
            <div className="mb-3 border-b border-line px-2 pb-3">
              <p className="text-2xl font-bold tracking-tight">MalerHub</p>
              <p className="text-base text-muted [overflow-wrap:anywhere]">{displayName}</p>
            </div>
            <Drawer.Title className="px-2 pb-2 text-xl font-bold">Mehr</Drawer.Title>
            <ul className="flex flex-col gap-1">
              {items.map((item) => {
                const { icon: Icon } = meta(item);
                const current = isActive(pathname, item);
                return (
                  <li key={item.href}>
                    {/* Echter Link (nicht Drawer.Close), damit er als Link vorgelesen wird. */}
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-lg font-semibold focus-visible:outline-3 focus-visible:outline-accent",
                        current ? "bg-accent-subtle text-accent" : "hover:bg-surface-2",
                      )}
                    >
                      <Icon aria-hidden="true" className="size-6 shrink-0" />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4">{footer}</div>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
