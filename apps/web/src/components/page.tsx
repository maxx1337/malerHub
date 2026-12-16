import { SignOutButton } from "@/app/sign-out-button";
import { cn } from "@/lib/utils";
import { navItems } from "@/server/nav";
import { getCurrentUser } from "@/server/session";
import { SidebarLinks } from "./sidebar-links";

/** Seitenleiste für Büro und Verwaltung: nur ab Desktop-Breite sichtbar, sonst nichts (Handy bleibt wie es ist). */
async function Sidebar() {
  const user = await getCurrentUser();
  if (!user) return null;
  const items = (await navItems(user.ctx)).map((i) => ({ href: i.href, label: i.short ?? i.label }));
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
}: {
  title: string;
  children: React.ReactNode;
  shell?: boolean;
  /** Breiterer Inhalt am Rechner, für Tabellen. */
  wide?: boolean;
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
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        {children}
      </main>
    </div>
  );
}
