import { can, roleHas } from "@malerhub/auth";
import {
  GRANT_IMPLIES,
  GRANTABLE_PERMISSIONS,
  GRANTABLE_ROLES,
  type GrantablePermission,
  type GrantableRole,
} from "@malerhub/db";
import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterTabs } from "@/components/filter-tabs";
import { ContainerQuery, hiddenBesideDetail, ListDetail } from "@/components/list-detail";
import { NoAccess, Page } from "@/components/page";
import { RevealRow } from "@/components/reveal-row";
import { EmptyState, Notice } from "@/components/ui";
import { card, cardList, cardRow } from "@/lib/card";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { GRANT_LABELS, GRANT_ROLE_LABELS, loadRights, type RightsPerson } from "@/server/rights";
import { requireUser } from "@/server/session";
import { saveRoleGrantsAction, saveUserGrantsAction } from "./actions";
import { type GrantOption, GrantsForm } from "./grants-form";

export const metadata: Metadata = { title: "Rechte" };

/** Rechte, die eine Rolle immer hat (dort nicht änderbar). */
const baseOf = (role: GrantableRole) => GRANTABLE_PERMISSIONS.filter((p) => roleHas(role, p));

const OPTIONS: GrantOption[] = GRANTABLE_PERMISSIONS.map((permission) => ({
  permission,
  ...GRANT_LABELS[permission],
  impliedBy: GRANTABLE_PERMISSIONS.filter((p) => GRANT_IMPLIES[p]?.includes(permission)),
}));

/** Nur ausdrücklich gesetzte Rechte zählen (eingeschlossene sind keine eigene Freischaltung). */
const explicit = (grants: GrantablePermission[]) =>
  grants.filter((p) => !grants.some((other) => GRANT_IMPLIES[other]?.includes(p)));

type Params = Promise<{ ansicht?: string | string[]; person?: string | string[] }>;
const PEOPLE_HREF = "/verwaltung/rechte?ansicht=personen";

/**
 * Rechte freischalten (ADR 0031), getrennt nach Rollen und einzelnen Personen. Die gewählte Person steht in
 * der Adresse (`?person=`), auch als Ziel aus dem Team.
 */
export default async function RightsPage({ searchParams }: { searchParams: Params }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "permissions.manage")) return <NoAccess title="Rechte" />;
  const { roles, people } = await loadRights(db(), ctx);
  const params = await searchParams;
  const person = people.find((p) => p.id === params.person);
  const view = params.ansicht === "personen" || person ? "personen" : "rollen";
  const inRole = (role: GrantableRole) => people.filter((p) => p.role === role).length;

  return (
    <Page title="Rechte" back={{ href: "/", label: "Start" }} wide>
      <ContainerQuery className="flex flex-col gap-6">
        <div className={cn("flex flex-col gap-4", person && hiddenBesideDetail)}>
          <Notice>
            Admin und Büro haben diese Rechte immer. Hier schalten Sie sie zusätzlich frei. Grundrechte einer
            Rolle lassen sich nicht wegnehmen. Das Protokoll und die Verwaltung von Personen bleiben immer bei
            Admin und Büro.
          </Notice>
          <FilterTabs
            label="Rechte für"
            active={view}
            items={[
              { id: "rollen", label: "Rollen", href: "/verwaltung/rechte" },
              { id: "personen", label: "Personen", href: PEOPLE_HREF, count: people.length },
            ]}
          />
        </div>
        {view === "rollen" ? (
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {GRANTABLE_ROLES.map((role) => (
              <section key={role} aria-labelledby={`rolle-${role}`} className={cn(card, "p-4 md:p-6")}>
                <h2 id={`rolle-${role}`} className="text-xl font-bold">
                  {GRANT_ROLE_LABELS[role]}
                </h2>
                <GrantsForm
                  action={saveRoleGrantsAction.bind(null, role)}
                  options={OPTIONS}
                  initial={explicit(roles[role])}
                  base={baseOf(role)}
                  legend={`Rechte für ${GRANT_ROLE_LABELS[role]}`}
                  scope={`Gilt für alle mit der Rolle ${GRANT_ROLE_LABELS[role]} (${inRole(role)} ${inRole(role) === 1 ? "Person" : "Personen"}).`}
                />
              </section>
            ))}
          </div>
        ) : people.length === 0 ? (
          <EmptyState title="Keine Personen">
            Zuständigkeiten gibt es nur für Personen mit der Rolle Geschäftsführung oder Baustelle.
          </EmptyState>
        ) : (
          <ListDetail
            detailLabel="Gewählte Person"
            placeholder="Wählen Sie links eine Person, zum Beispiel einen Vorarbeiter, der Führerscheine prüft."
            back={{ href: PEOPLE_HREF, label: "Alle Personen" }}
            list={
              <ul className={cardList} aria-label="Personen">
                {people.map((p) => (
                  <PersonRow key={p.id} person={p} selected={p === person} />
                ))}
              </ul>
            }
            detail={
              person && (
                <div className={cn(card, "p-4 md:p-6")}>
                  <h2 className="text-2xl font-bold">{person.displayName}</h2>
                  <p className="text-base text-muted">
                    {GRANT_ROLE_LABELS[person.role]}. Eigene Rechte gelten zusätzlich zu denen der Rolle.
                  </p>
                  <GrantsForm
                    key={person.id}
                    action={saveUserGrantsAction.bind(null, person.id)}
                    options={OPTIONS}
                    initial={explicit(person.grants)}
                    base={baseOf(person.role)}
                    inherited={roles[person.role]}
                    legend={`Zuständigkeiten für ${person.displayName}`}
                    scope={`Gilt nur für ${person.displayName}.`}
                  />
                </div>
              )
            }
          />
        )}
      </ContainerQuery>
    </Page>
  );
}

function PersonRow({ person, selected }: { person: RightsPerson; selected: boolean }) {
  const own = explicit(person.grants).length;
  return (
    <li>
      {selected && <RevealRow />}
      <Link
        href={`${PEOPLE_HREF}&person=${person.id}`}
        aria-current={selected ? "true" : undefined}
        className={cn(cardRow, selected && "bg-accent-subtle hover:bg-accent-subtle")}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-lg font-semibold">{person.displayName}</span>
          <span className="text-base text-muted">
            {GRANT_ROLE_LABELS[person.role]}
            {own > 0 && ` · ${own} ${own === 1 ? "Zuständigkeit" : "Zuständigkeiten"}`}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-muted" />
      </Link>
    </li>
  );
}
