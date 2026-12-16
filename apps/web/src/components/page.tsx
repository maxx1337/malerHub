import Link from "next/link";
import { SignOutButton } from "@/app/sign-out-button";
import { LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { navItems } from "@/server/nav";
import { getCurrentUser } from "@/server/session";
import { SidebarLinks } from "./sidebar-links";

/** Seitenleiste für Büro und Verwaltung: nur ab Desktop-Breite sichtbar, sonst nichts (Handy bleibt wie es ist). */
async function Sidebar() {
  const user = await getCurrentUser();
  if (!user) return null;
  const items = (await navItems(user.ctx)).map((i) => ({
    href: i.href,
    label: i.short ?? i.label,
    match: i.match,
  }));
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r-2 border-neutral-200 bg-neutral-50 p-4 lg:flex">
      <div>
        <p className="text-xl font-bold">MalerHub</p>
        <p className="text-base text-neutral-700">{user.displayName}</p>
      </div>
      <nav aria-label="Bereiche" className="flex flex-col gap-1">
        <SidebarLinks items={[{ href: "/", label: "Start" }, ...items]} />
      </nav>
      <div className="mt-auto">
        <SignOutButton />
      </div>
    </aside>
  );
}

/** Zurück-Link über der Überschrift: Ziel steht im Text, Touch-Ziel 48 px. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="-ml-2 flex min-h-12 w-fit items-center gap-1 rounded-xl px-2 text-lg font-semibold text-sky-800 hover:bg-sky-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      >
        <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {children}
    </Link>
  );
}

/**
 * Seitenrahmen. Handy: eine schmale Spalte. Ab `lg` (Büro am Rechner): Seitenleiste links und
 * breiter Inhalt. `shell={false}` für Seiten ohne Anmeldung und die statische Offline-Seite
 * (ADR 0026: darf keine Serverdaten lesen).
 */
export function Page({
  title,
  children,
  shell = true,
  wide = false,
  back,
}: {
  title: string;
  children: React.ReactNode;
  shell?: boolean;
  /** Breiterer Inhalt am Rechner, für Tabellen. */
  wide?: boolean;
  /** Weg eine Ebene höher, mit Ziel im Text („Start“, „Führerscheine“). */
  back?: { href: string; label: string };
}) {
  return (
    <div className="lg:flex">
      {shell && <Sidebar />}
      <main
        className={cn(
          "mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 py-8",
          shell && (wide ? "lg:max-w-7xl" : "lg:max-w-5xl"),
          shell && "lg:flex-1 lg:px-10 lg:py-10",
        )}
      >
        {back && (
          // Am Rechner führt die Seitenleiste zum Start, dort wäre „Start“ doppelt.
          <div className={cn(shell && back.href === "/" && "lg:hidden")}>
            <BackLink href={back.href}>{back.label}</BackLink>
          </div>
        )}
        <h1
          className={cn(
            "text-3xl font-bold tracking-tight",
            back && "-mt-4",
            back && shell && back.href === "/" && "lg:mt-0",
          )}
        >
          {title}
        </h1>
        {children}
      </main>
    </div>
  );
}

/** Seite ohne passendes Recht (z. B. Baustelle öffnet einen Büro-Link): klare Meldung, Weg zum Start. */
export function NoAccess({ title }: { title: string }) {
  return (
    <Page title={title} back={{ href: "/", label: "Start" }}>
      <Notice tone="error">
        Dafür haben Sie keine Berechtigung. Diese Seite ist für andere Aufgaben im Betrieb.
      </Notice>
      <LinkButton href="/">Zur Startseite</LinkButton>
    </Page>
  );
}
