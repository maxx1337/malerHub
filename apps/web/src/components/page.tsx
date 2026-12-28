import { cookies } from "next/headers";
import { SignOutButton } from "@/app/sign-out-button";
import { BackLink } from "@/components/back-link";
import { RememberedBackLink } from "@/components/list-memory";
import { LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { currentBrand } from "@/server/brand";
import { getCurrentUser } from "@/server/session";
import { shellItems } from "@/server/shell";
import { AppShell } from "./app-shell";

/**
 * App-Rahmen für angemeldete Seiten: Bottom-Navigation (unter 1024 px) oder Seitenleiste (Desktop),
 * siehe `AppShell`. Ohne Anmeldung nur der Inhalt.
 */
async function Shell({ children }: { children: React.ReactNode }) {
  // Vor allen anderen `await`: Bricht der Browser die Anfrage während des Renderns ab (Formular
  // ohne JavaScript abgeschickt, dann Seitenwechsel), schaltet Next wegen `after()` (server/live.ts)
  // in die Phase „after“, und ein späteres `cookies()` wirft einen Fehler ins Server-Log.
  const cookieStore = await cookies();
  const user = await getCurrentUser();
  if (!user) return <>{children}</>;
  const items = await shellItems(user.ctx);
  const collapsed = cookieStore.get("sidebar")?.value === "collapsed";
  return (
    <AppShell
      items={items}
      brand={await currentBrand()}
      displayName={user.displayName}
      collapsed={collapsed}
      footer={<SignOutButton />}
    >
      {children}
    </AppShell>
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
  titleInfo,
  children,
  shell = true,
  wide = false,
  action,
  back,
  header,
}: {
  title: string;
  /** Kurze Zeile unter der Überschrift, z. B. das Datum auf „Heute“. */
  subtitle?: React.ReactNode;
  /** Dezente Angabe neben der Überschrift, z. B. die Trefferzahl. */
  titleInfo?: string;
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
  /** `remember`: Zurück führt zur Liste, wie sie verlassen wurde (`RememberList`). */
  back?: { href: string; label: string; remember?: boolean };
  /** Über der Überschrift, z. B. der Betrieb auf Anmeldung und Einladung. */
  header?: React.ReactNode;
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
      {header}
      {up && (
        <div>
          {up.remember ? (
            <RememberedBackLink path={up.href}>{up.label}</RememberedBackLink>
          ) : (
            <BackLink href={up.href}>{up.label}</BackLink>
          )}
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
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h1 className="text-3xl leading-tight font-bold tracking-tight xl:text-4xl">{title}</h1>
            {titleInfo && <p className="text-base text-muted">{titleInfo}</p>}
          </div>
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
