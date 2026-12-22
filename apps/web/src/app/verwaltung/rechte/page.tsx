import { can, roleHas } from "@malerhub/auth";
import {
  GRANT_IMPLIES,
  GRANTABLE_PERMISSIONS,
  GRANTABLE_ROLES,
  type GrantablePermission,
} from "@malerhub/db";
import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import { NoAccess, Page } from "@/components/page";
import { EmptyState, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { GRANT_LABELS, GRANT_ROLE_LABELS, loadRights } from "@/server/rights";
import { requireUser } from "@/server/session";
import { saveRoleGrantsAction, saveUserGrantsAction } from "./actions";
import { type GrantOption, GrantsForm } from "./grants-form";

export const metadata: Metadata = { title: "Rechte – MalerHub" };

/** Rechte, die die Geschäftsführung schon als Standard hat (dort nicht zur Auswahl). */
const BASE_MANAGEMENT = new Set<GrantablePermission>(
  GRANTABLE_PERMISSIONS.filter((p) => roleHas("management", p)),
);

const OPTIONS: GrantOption[] = GRANTABLE_PERMISSIONS.map((permission) => ({
  permission,
  ...GRANT_LABELS[permission],
  impliedBy: GRANTABLE_PERMISSIONS.filter((p) => GRANT_IMPLIES[p]?.includes(permission)),
}));

/** Nur ausdrücklich gesetzte Rechte zählen (eingeschlossene sind keine eigene Freischaltung). */
const explicit = (grants: GrantablePermission[]) =>
  grants.filter((p) => !grants.some((other) => GRANT_IMPLIES[other]?.includes(p)));

export default async function RightsPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "permissions.manage")) return <NoAccess title="Rechte" />;
  const { roles, people } = await loadRights(db(), ctx);

  return (
    <Page title="Rechte" back={{ href: "/", label: "Start" }} wide>
      <Notice>
        Admin und Büro haben diese Rechte immer. Hier können Sie sie zusätzlich für die Geschäftsführung, die
        Baustelle oder einzelne Personen freischalten. Rechte, die eine Rolle schon hat, lassen sich nicht
        wegnehmen. Das Protokoll und die Verwaltung von Personen bleiben immer bei Admin und Büro.
      </Notice>

      <section aria-labelledby="rollen" className="flex flex-col gap-3">
        <h2 id="rollen" className="text-2xl font-bold">
          Für eine ganze Rolle
        </h2>
        <div className="grid gap-4 xl:grid-cols-2">
          {GRANTABLE_ROLES.map((role) => (
            <div key={role} className={cn(card, "p-4 md:p-6")}>
              <h3 className="text-xl font-semibold">{GRANT_ROLE_LABELS[role]}</h3>
              <p className="text-base text-muted">
                {role === "management"
                  ? "Sieht ohnehin alle Meldungen und die Übersicht der Führerscheinkontrolle."
                  : "Sieht ohnehin nur eigene Meldungen und die eigene Führerscheinkontrolle."}
              </p>
              <GrantsForm
                action={saveRoleGrantsAction.bind(null, role)}
                options={OPTIONS.filter((o) => role !== "management" || !BASE_MANAGEMENT.has(o.permission))}
                initial={explicit(roles[role])}
                legend={`Rechte für ${GRANT_ROLE_LABELS[role]}`}
              />
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="personen" className="flex flex-col gap-3">
        <h2 id="personen" className="text-2xl font-bold">
          Für einzelne Personen (Zuständigkeiten)
        </h2>
        <p className="text-base text-muted">
          Zum Beispiel ein Vorarbeiter, der Führerscheine prüft. Gilt zusätzlich zu den Rechten der Rolle.
        </p>
        {people.length === 0 ? (
          <EmptyState title="Keine Personen">
            Zuständigkeiten gibt es nur für Personen mit der Rolle Geschäftsführung oder Baustelle.
          </EmptyState>
        ) : (
          <ul className="grid items-start gap-3 xl:grid-cols-2" aria-label="Personen">
            {people.map((person) => {
              const own = explicit(person.grants);
              return (
                <li key={person.id}>
                  <details className={cn(card, "group")}>
                    <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-2 hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-lg font-semibold">{person.displayName}</span>
                        <span className="text-base text-muted">
                          {GRANT_ROLE_LABELS[person.role]}
                          {own.length > 0 &&
                            ` · ${own.length} ${own.length === 1 ? "Zuständigkeit" : "Zuständigkeiten"}`}
                        </span>
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className="size-6 shrink-0 text-muted transition-transform group-open:rotate-180"
                      />
                    </summary>
                    <div className="border-t border-line px-4 pb-4">
                      <GrantsForm
                        action={saveUserGrantsAction.bind(null, person.id)}
                        options={OPTIONS.filter(
                          (o) => person.role !== "management" || !BASE_MANAGEMENT.has(o.permission),
                        )}
                        initial={own}
                        inherited={roles[person.role]}
                        legend={`Zuständigkeiten für ${person.displayName}`}
                      />
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Page>
  );
}
