import { cookies } from "next/headers";
import Link from "next/link";
import { SignOutButton } from "@/app/sign-out-button";
import { LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { navItems } from "@/server/nav";
import { getCurrentUser } from "@/server/session";
import { AppShell } from "./app-shell";

/**
 * App-Rahmen für angemeldete Seiten: Bottom-Navigation (unter 1024 px) oder Seitenleiste (Desktop),
 * siehe `AppShell`. Ohne Anmeldung nur der Inhalt.
 */
async function Shell({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return <>{children}</>;
  const items = await navItems(user.ctx);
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
 * Seitenrahmen. Handy: eine schmale Spalte über der Bottom-Navigation, ohne obere Leiste; die Seite
 * beginnt mit der Überschrift. Ab `md` (Tablet, 768 px): Inhalt breiter. Ab `xl` (Desktop, 1024 px): Sidebar, Tabellen und Raster. `shell={false}` für Seiten ohne Anmeldung und die statische Offline-Seite
 * (ADR 0026: darf keine Serverdaten lesen).
 */
export function Page({
  title,
  subtitle,
  children,
  shell = true,
  wide = false,
  action,
  back,
}: {
  title: string;
  /** Kurze Zeile unter der Überschrift, z. B. das Datum auf „Heute“. */
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  shell?: boolean;
  /**
   * Breiterer Inhalt ab Tablet quer und am Rechner, für Tabellen, Raster und Liste mit Detail.
   * `"full"`: auf jeder Breite der ganze Platz mit schmalem Rand (16/24 px).
   */
  wide?: boolean | "full";
  /** Hauptaktion der Seite rechts neben der Überschrift; rutscht bei wenig Platz darunter. */
  action?: React.ReactNode;
  /** Weg eine Ebene höher, mit Ziel im Text („Start“, „Führerscheine“). */
  back?: { href: string; label: string };
}) {
  const full = wide === "full";
  // Mit Rahmen führt die Navigation auf jeder Breite zum Start, „Start“ wäre doppelt.
  const up = shell && back?.href === "/" ? undefined : back;
  const content = (
    <main
      className={cn(
        "mx-auto flex w-full max-w-md flex-col gap-6 pb-8",
        // Mit Rahmen: Abstand zur Notch hier, es gibt keine obere Leiste.
        shell
          ? "flex-1 px-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-[max(2rem,env(safe-area-inset-top))] xl:pt-[max(2.5rem,env(safe-area-inset-top))]"
          : "min-h-dvh px-5 pt-[max(2rem,env(safe-area-inset-top))]",
        shell && (wide ? "md:max-w-5xl md:px-8" : "md:max-w-3xl md:px-8"),
        shell && (wide ? "xl:max-w-7xl" : "xl:max-w-5xl"),
        // Rand 24 px bei 1024 px (dort kostet die Seitenleiste Breite), bis 40 px ab 1280 px.
        shell && "xl:px-[clamp(1.5rem,6.25vw-2.5rem,2.5rem)]",
        full &&
          "max-w-none gap-4 px-4 md:px-6 md:pt-[max(1.5rem,env(safe-area-inset-top))] xl:gap-6 xl:px-[clamp(1.5rem,20vw-14.5rem,3.5rem)] xl:pt-8",
      )}
    >
      {up && (
        <div>
          <BackLink href={up.href}>{up.label}</BackLink>
        </div>
      )}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
          full && "min-h-12",
          up && !full && "-mt-4",
        )}
      >
        <div className="min-w-0">
          <h1 className="text-3xl leading-tight font-bold tracking-tight xl:text-4xl">{title}</h1>
          {subtitle && <p className="mt-1 text-lg text-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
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
