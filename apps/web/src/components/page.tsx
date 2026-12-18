import { cookies } from "next/headers";
import Link from "next/link";
import { SignOutButton } from "@/app/sign-out-button";
import { LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { navItems } from "@/server/nav";
import { getCurrentUser } from "@/server/session";
import { AppShell } from "./app-shell";

/**
 * App-Rahmen für angemeldete Seiten: Bottom-Navigation (Handy), Rail (Tablet), Sidebar (Desktop),
 * siehe `AppShell`. Ohne Anmeldung nur der Inhalt.
 */
async function Shell({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return <>{children}</>;
  const items = (await navItems(user.ctx)).map((i) => ({
    href: i.href,
    label: i.short ?? i.label,
    match: i.match,
  }));
  const collapsed = (await cookies()).get("sidebar")?.value === "collapsed";
  return (
    <AppShell items={items} displayName={user.displayName} collapsed={collapsed} footer={<SignOutButton />}>
      {children}
    </AppShell>
  );
}

/** Zurück-Link über der Überschrift: Ziel steht im Text, Touch-Ziel 48 px. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="-ml-2 flex min-h-12 w-fit items-center gap-1 rounded-xl px-2 text-lg font-semibold text-accent hover:bg-accent-subtle focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
 * Seitenrahmen. Handy: eine schmale Spalte über der Bottom-Navigation. Ab `md` (Tablet, 768 px): Rail
 * links, Inhalt breiter. Ab `xl` (Desktop, 1280 px): Sidebar, Tabellen und Raster. `shell={false}` für Seiten ohne Anmeldung und die statische Offline-Seite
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
  /** Breiterer Inhalt ab Tablet quer und am Rechner, für Tabellen, Raster und Liste mit Detail. */
  wide?: boolean;
  /** Weg eine Ebene höher, mit Ziel im Text („Start“, „Führerscheine“). */
  back?: { href: string; label: string };
}) {
  const content = (
    <main
      className={cn(
        "mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-8",
        shell && (wide ? "md:max-w-5xl md:px-8" : "md:max-w-3xl md:px-8"),
        shell && (wide ? "xl:max-w-7xl" : "xl:max-w-5xl"),
        shell && "xl:px-10 xl:pt-10",
      )}
    >
      {back && (
        // Ab Tablet führt die Navigation zum Start, dort wäre „Start“ doppelt.
        <div className={cn(shell && back.href === "/" && "md:hidden")}>
          <BackLink href={back.href}>{back.label}</BackLink>
        </div>
      )}
      <h1
        className={cn(
          "text-3xl font-bold tracking-tight",
          back && "-mt-4",
          back && shell && back.href === "/" && "md:mt-0",
        )}
      >
        {title}
      </h1>
      {children}
    </main>
  );
  return shell ? <Shell>{content}</Shell> : content;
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
