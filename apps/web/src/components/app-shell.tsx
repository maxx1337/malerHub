"use client";
import { Drawer } from "@base-ui/react/drawer";
import { Popover } from "@base-ui/react/popover";
import {
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Ellipsis,
  FileDown,
  GraduationCap,
  HardHat,
  History,
  House,
  IdCard,
  KeyRound,
  type LucideIcon,
  Megaphone,
  MessageSquare,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Smartphone,
  UserRound,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import type { Brand } from "@/lib/brand";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";
import { SidebarBrand } from "./brand-mark";

export interface ShellItem {
  href: string;
  /** Text in Seitenleiste und „Mehr“. */
  label: string;
  /** Abschnitt der Navigation, siehe `server/nav.ts`. */
  group: "main" | "admin" | "help" | "profile";
  /** Fester Platz in der Bottom-Navigation. */
  tab?: boolean;
  /** Offene Vorgänge, nur in der Seitenleiste: Zahl und Wort für Screenreader („5 offen“). */
  count?: number;
  /** Pfad, unter dem der Eintrag als aktuelle Seite gilt (Standard: `href`). */
  match?: string;
}

/**
 * Icon und sehr kurzer Text (Bottom-Navigation, eingeklappte Leiste) je Bereich. Unbekannte: Punkte.
 * `wide`: Name für die ausgeklappte Leiste mit weichem Trennzeichen, falls er dort nicht in eine Zeile passt.
 */
const META: { prefix: string; icon: LucideIcon; tab: string; wide?: string }[] = [
  { prefix: "/baustellen", icon: HardHat, tab: "Baustellen" },
  { prefix: "/meldungen", icon: MessageSquare, tab: "Meldungen" },
  { prefix: "/fuehrerschein", icon: IdCard, tab: "Führerschein", wide: "Führerschein\u00ADkontrolle" },
  { prefix: "/unterweisungen", icon: GraduationCap, tab: "Unterweisung", wide: "Unter\u00ADweisungen" },
  { prefix: "/aushaenge", icon: Megaphone, tab: "Aushänge" },
  { prefix: "/team", icon: Users, tab: "Team" },
  { prefix: "/verwaltung/importe", icon: FileDown, tab: "Importe" },
  { prefix: "/verwaltung/protokoll", icon: History, tab: "Protokoll" },
  { prefix: "/verwaltung/rechte", icon: KeyRound, tab: "Rechte" },
  { prefix: "/verwaltung/betrieb", icon: Palette, tab: "Design", wide: "Erscheinungsbild" },
  { prefix: "/suche", icon: Search, tab: "Suchen" },
  { prefix: "/hilfe", icon: CircleHelp, tab: "Hilfe" },
  { prefix: "/konto", icon: UserRound, tab: "Konto" },
  { prefix: "/geraet", icon: Smartphone, tab: "Gerät" },
];
const START: ShellItem = { href: "/", label: "Heute", match: "/", group: "main", tab: true };

function meta(item: ShellItem): { icon: LucideIcon; tab: string; wide?: string } {
  if (item.href === "/") return { icon: House, tab: "Heute" };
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

/** Abschnitte in Leserichtung; leere fallen weg. Das Profil steht getrennt darunter. */
function sections(items: ShellItem[]) {
  return [
    { id: "main", title: "Betrieb", items: items.filter((i) => i.group === "main") },
    { id: "admin", title: "Verwaltung", items: items.filter((i) => i.group === "admin") },
    { id: "help", items: items.filter((i) => i.group === "help") },
  ].filter((s) => s.items.length > 0);
}

/**
 * App-Rahmen in zwei Stufen (docs/design.md), gesteuert nur über CSS-Breakpoints:
 * Unter 1024 px: nur die Bottom-Navigation (Daumenzone) mit festen Zielen und „Mehr“ (Bottom-Sheet mit
 * allen weiteren Bereichen, Namen und Abmelden). Ab 1024 px: Seitenleiste, einklappbar (Cookie, damit
 * der Server gleich richtig rendert). Feste Leisten halten Abstand zu Notch und Home-Indikator.
 */
export function AppShell({
  items,
  brand,
  displayName,
  collapsed: initialCollapsed,
  footer,
  children,
}: {
  items: ShellItem[];
  brand: Brand;
  displayName: string;
  collapsed: boolean;
  /** Im Benutzerprofil und unten in „Mehr“ (Abmelden). */
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  useSearchShortcut(pathname);
  const all = [START, ...items];
  const tabs = all.filter((i) => i.tab);
  const more = all.filter((i) => !i.tab);
  // Die Suche steht am Rechner in der Kopfzeile.
  const side = all.filter((i) => i.href !== SEARCH_HREF);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    // biome-ignore lint/suspicious/noDocumentCookie: einfaches UI-Cookie ohne Personenbezug, ein Jahr
    document.cookie = `sidebar=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <div className="flex min-h-dvh flex-col xl:flex-row" data-sidebar={collapsed ? "collapsed" : "open"}>
      {/* `--bar-height`: Höhe des Offline- oder Update-Hinweises (`PwaClient`), die Leiste beginnt darunter. */}
      <aside
        className={cn(
          "sticky top-[var(--bar-height,0px)] hidden h-[calc(100dvh-var(--bar-height,0px))] shrink-0 flex-col gap-2 border-r border-line bg-sidebar py-4 xl:flex",
          "w-26 px-2 pt-[max(1rem,env(safe-area-inset-top))] pl-[max(0.5rem,env(safe-area-inset-left))]",
          !collapsed && "xl:w-58 xl:px-2",
        )}
      >
        <div
          className={cn(
            "flex items-center justify-center gap-2 pb-2",
            collapsed ? "flex-col" : "justify-between pl-2",
          )}
        >
          <SidebarBrand brand={brand} collapsed={collapsed} />
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? "Seitenleiste ausklappen" : "Seitenleiste einklappen"}
            aria-expanded={!collapsed}
            className="flex size-12 items-center justify-center rounded-lg text-muted hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-accent"
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" className="size-6" />
            ) : (
              <PanelLeftClose aria-hidden="true" className="size-6" />
            )}
          </button>
        </div>
        {/* Nur die Bereiche scrollen, das Profil bleibt unten sichtbar. */}
        <nav aria-label="Bereiche" className="-m-1 min-h-0 flex-1 overflow-y-auto p-1">
          {sections(side).map((section, index) => (
            <Fragment key={section.id}>
              {index > 0 && <hr className="mx-2 my-2 border-line" />}
              {section.title && (
                <h2
                  id={`bereiche-${section.id}`}
                  className={cn("px-3 pb-1 text-sm font-semibold text-muted", collapsed && "sr-only")}
                >
                  {section.title}
                </h2>
              )}
              <ul className="flex flex-col gap-1" aria-labelledby={section.title && `bereiche-${section.id}`}>
                {section.items.map((item) => (
                  <li key={item.href}>
                    <SidebarLink item={item} pathname={pathname} collapsed={collapsed} />
                  </li>
                ))}
              </ul>
            </Fragment>
          ))}
        </nav>
        <ProfileMenu
          items={all.filter((i) => i.group === "profile")}
          pathname={pathname}
          displayName={displayName}
          collapsed={collapsed}
          footer={footer}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] xl:pb-0">
        <TopBar items={all} pathname={pathname} />
        {children}
      </div>

      <nav
        aria-label="Hauptnavigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] xl:hidden"
      >
        <ul className="mx-auto flex max-w-3xl">
          {tabs.map((item) => {
            const { icon: Icon, tab } = meta(item);
            const active = isActive(pathname, item);
            return (
              <li key={item.href} className="min-w-0 flex-1">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(tabClass, active ? "font-bold text-accent" : "text-muted")}
                >
                  <TabIcon icon={Icon} active={active} />
                  {tab}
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

const SEARCH_HREF = "/suche";

/**
 * Kopfzeile am Rechner: wo bin ich (Abschnitt und Bereich), Suche und Hilfe. Scrollt mit der Seite, damit
 * feste Tabellenköpfe oben anliegen können. Der Zurück-Weg von Unterseiten bleibt am Seitentitel.
 */
function TopBar({ items, pathname }: { items: ShellItem[]; pathname: string }) {
  const current = items.find((i) => isActive(pathname, i));
  const group = current && { main: "Betrieb", admin: "Verwaltung", help: null, profile: null }[current.group];
  return (
    <header className="hidden min-h-16 items-center justify-between gap-4 border-b border-line bg-surface px-[clamp(1.5rem,6.25vw-2.5rem,2.5rem)] pt-[env(safe-area-inset-top)] xl:flex">
      <nav aria-label="Pfad" className="min-w-0">
        {current && (
          <ol className="flex items-center gap-2 text-base">
            {group && (
              <li className="flex items-center gap-2 text-muted">
                {group}
                <ChevronRight aria-hidden="true" className="size-4" />
              </li>
            )}
            <li className="min-w-0">
              <Link
                href={current.href}
                aria-current={pathname === current.href ? "page" : undefined}
                className="flex min-h-12 items-center rounded-lg px-1 font-semibold hover:underline focus-visible:outline-3 focus-visible:outline-accent"
              >
                {current.label}
              </Link>
            </li>
          </ol>
        )}
      </nav>
      <div className="flex shrink-0 items-center gap-2">
        {/* Link statt Feld: Vorschläge gibt es nicht, gesucht wird auf der eigenen Seite. */}
        <Link
          href={SEARCH_HREF}
          aria-keyshortcuts="Control+K Meta+K"
          className="flex min-h-12 w-72 items-center gap-2 rounded-xl border border-line-strong bg-bg px-3 text-base text-muted hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Search aria-hidden="true" className="size-5 shrink-0" />
          <span className="flex-1">Im Betrieb suchen</span>
          <span aria-hidden="true" className="rounded-lg border border-line bg-surface px-2 text-sm">
            Strg K
          </span>
        </Link>
        <Link
          href="/hilfe"
          aria-label="Hilfe"
          className="flex size-12 items-center justify-center rounded-lg text-muted hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-accent"
        >
          <CircleHelp aria-hidden="true" className="size-6" />
        </Link>
      </div>
    </header>
  );
}

/** Ziel der Bottom-Navigation (mindestens 64 px hoch). Kein Abschneiden: Die Kurztexte passen ab 320 px. */
const tabClass =
  "flex min-h-16 flex-col items-center justify-center gap-1 text-[min(0.75rem,3.5vw)] font-semibold focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-accent md:text-sm";

function TabIcon({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) {
  return (
    <span
      className={cn("flex h-8 w-14 items-center justify-center rounded-full", active && "bg-accent-subtle")}
    >
      <Icon aria-hidden="true" className="size-6" strokeWidth={active ? 2.5 : 2} />
    </span>
  );
}

const sidebarRow =
  "flex w-full rounded-lg font-semibold focus-visible:outline-3 focus-visible:outline-accent";
const sidebarRail = "min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs";
const sidebarWide = "min-h-12 items-center gap-2.5 px-2 text-left text-base";

function SidebarLink({
  item,
  pathname,
  collapsed,
}: {
  item: ShellItem;
  pathname: string;
  collapsed: boolean;
}) {
  const { icon: Icon, tab, wide } = meta(item);
  const active = isActive(pathname, item);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        sidebarRow,
        "relative",
        collapsed ? sidebarRail : sidebarWide,
        active ? "bg-accent-subtle font-bold text-accent" : "text-fg hover:bg-surface-2",
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn("shrink-0", collapsed ? "size-6" : "size-5")}
        strokeWidth={active ? 2.5 : 2}
      />
      <span className="min-w-0">{collapsed ? tab : (wide ?? item.label)}</span>
      {item.count ? (
        <strong
          className={cn(
            "flex h-6 min-w-6 items-center justify-center rounded-full bg-accent px-1.5 text-sm leading-none text-on-accent tabular-nums",
            collapsed ? "absolute top-1 right-3" : "ml-auto",
          )}
        >
          {item.count > 99 ? "99+" : item.count}
          <span className="sr-only"> offen</span>
        </strong>
      ) : null}
    </Link>
  );
}

/** Zeile in „Mehr“ und im Benutzerprofil: echter Link, Tippen schließt die Ebene. */
function PanelLink({
  item,
  pathname,
  onNavigate,
}: {
  item: ShellItem;
  pathname: string;
  onNavigate: () => void;
}) {
  const { icon: Icon } = meta(item);
  const current = isActive(pathname, item);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-lg px-3 text-lg font-semibold focus-visible:outline-3 focus-visible:outline-accent",
        current ? "bg-accent-subtle text-accent" : "hover:bg-surface-2",
      )}
    >
      <Icon aria-hidden="true" className={cn("size-6 shrink-0", !current && "text-muted")} />
      {item.label}
    </Link>
  );
}

/** Benutzerprofil unten in der Seitenleiste: Name, dahinter Konto, Gerät und Abmelden. */
function ProfileMenu({
  items,
  pathname,
  displayName,
  collapsed,
  footer,
}: {
  items: ShellItem[];
  pathname: string;
  displayName: string;
  collapsed: boolean;
  footer: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const active = items.some((i) => isActive(pathname, i));
  return (
    <div className="shrink-0 border-t border-line pt-2">
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          aria-label={`Benutzerprofil: ${displayName}`}
          className={cn(
            sidebarRow,
            collapsed ? sidebarRail : sidebarWide,
            active ? "bg-accent-subtle text-accent" : "hover:bg-surface-2",
          )}
        >
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-sm font-bold text-accent",
              active && "bg-surface",
            )}
          >
            <span aria-hidden="true">{initials(displayName)}</span>
          </span>
          {collapsed ? (
            "Profil"
          ) : (
            <>
              <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">{displayName}</span>
              <ChevronsUpDown aria-hidden="true" className="size-5 shrink-0 text-muted" />
            </>
          )}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="top" align="start" sideOffset={8} collisionPadding={8} className="z-40">
            <Popover.Popup className="flex max-h-(--available-height) w-72 flex-col gap-2 overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-float outline-none">
              <Popover.Title className="px-3 pt-2 text-base font-bold [overflow-wrap:anywhere]">
                {displayName}
              </Popover.Title>
              <ul className="flex flex-col gap-1">
                {items.map((item) => (
                  <li key={item.href}>
                    <PanelLink item={item} pathname={pathname} onNavigate={() => setOpen(false)} />
                  </li>
                ))}
              </ul>
              {footer}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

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

/** „Mehr“ unter 1024 px: alle Bereiche ohne festen Platz, gruppiert wie die Seitenleiste, dazu Profil und Abmelden. */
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
  const close = () => setOpen(false);
  const list = (entries: ShellItem[], labelledBy?: string) => (
    <ul className="flex flex-col gap-1" aria-labelledby={labelledBy}>
      {entries.map((item) => (
        <li key={item.href}>
          {/* Echter Link (nicht Drawer.Close), damit er als Link vorgelesen wird. */}
          <PanelLink item={item} pathname={pathname} onNavigate={close} />
        </li>
      ))}
    </ul>
  );
  return (
    <Drawer.Root open={open} onOpenChange={setOpen}>
      <Drawer.Trigger className={cn(tabClass, "w-full", active ? "font-bold text-accent" : "text-muted")}>
        <TabIcon icon={Ellipsis} active={active} />
        Mehr
      </Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-30 min-h-dvh bg-black opacity-[calc(0.4*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[240ms] data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0 motion-reduce:transition-none" />
        <Drawer.Viewport className="fixed inset-0 z-30 flex items-end justify-center">
          <Drawer.Popup className="max-h-[85svh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-xl bg-surface px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-float outline-none [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)] data-swiping:select-none motion-reduce:transition-none">
            <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
            <Drawer.Title className="px-3 pb-2 text-2xl font-bold">Mehr</Drawer.Title>
            {sections(items).map((section) => (
              <div key={section.id} className="mb-2 border-b border-line pb-2">
                {section.title && (
                  <h3 id={`mehr-${section.id}`} className="px-3 pt-1 pb-1 text-base font-semibold text-muted">
                    {section.title}
                  </h3>
                )}
                {list(section.items, section.title && `mehr-${section.id}`)}
              </div>
            ))}
            <p id="mehr-profil" className="px-3 pt-1 pb-1 text-base text-muted [overflow-wrap:anywhere]">
              Angemeldet als <strong className="text-fg">{displayName}</strong>
            </p>
            {list(
              items.filter((i) => i.group === "profile"),
              "mehr-profil",
            )}
            <div className="mt-4">{footer}</div>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
