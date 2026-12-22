import { requireOperator } from "@/server/operator";
import { OperatorNav } from "../operator-nav";
import { OperatorSignOut } from "../sign-out";

/**
 * Rahmen der Betreiber-Konsole (ADR 0021, 0033): Seitenleiste ab Tablet, oben am Handy.
 * Anmeldung und Einladung liegen außerhalb dieser Gruppe und haben keinen Rahmen.
 */
export default async function OperatorLayout({ children }: { children: React.ReactNode }) {
  const operator = await requireOperator();
  return (
    <div className="min-h-dvh md:flex">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-surface-2 px-3 py-6 md:flex">
        <p className="px-3 text-xl font-bold">MalerHub Betreiber</p>
        <OperatorNav orientation="vertical" />
        <div className="mt-auto flex flex-col gap-2 px-1">
          <p className="text-base text-muted">
            Angemeldet: <span className="font-semibold text-fg">{operator.displayName}</span>
          </p>
          <OperatorSignOut />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-col gap-3 border-b border-line bg-surface-2 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-2 md:hidden">
          <p className="text-lg font-bold">MalerHub Betreiber</p>
          <OperatorNav orientation="horizontal" />
        </header>
        <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-5 py-8 md:px-8 xl:px-10">
          {children}
          <div className="mt-auto md:hidden">
            <OperatorSignOut />
          </div>
        </main>
      </div>
    </div>
  );
}
