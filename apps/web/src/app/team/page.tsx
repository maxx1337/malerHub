import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterTabs } from "@/components/filter-tabs";
import { compactInputClass } from "@/components/form";
import { ContainerQuery } from "@/components/list-detail";
import { RememberList } from "@/components/list-memory";
import { NoAccess, Page } from "@/components/page";
import { Button, EmptyState } from "@/components/ui";
import { actionLink } from "@/lib/card";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/session";
import { AddPersonButton } from "./add-person-button";
import { ADD_PERSON_SECTION_ID } from "./create-user-fields";
import { CreateUserForm } from "./create-user-form";
import { listGap, listSurface, rowColumns } from "./list-layout";
import { MemberRow } from "./member-row";
import { loadMemberRows } from "./member-rows";

export const metadata: Metadata = { title: "Team" };

/** Suche und Rolle stehen in der Adresse, damit Zurück aus der Personenseite dieselbe Liste zeigt. */
export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; rolle?: string | string[] }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "users.view")) return <NoAccess title="Team" />;
  const { rows: all, roles, assignable } = await loadMemberRows(ctx);
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const role = roles.find((r) => r.key === params.rolle)?.key;
  const found = all.filter((m) =>
    m.displayName.toLocaleLowerCase("de").includes(query.toLocaleLowerCase("de")),
  );
  const rows = role ? found.filter((m) => m.roleKey === role) : found;
  const href = (rolle?: string) => {
    const p = new URLSearchParams({ ...(query && { q: query }), ...(rolle && { rolle }) }).toString();
    return p ? `/team?${p}` : "/team";
  };
  const columns = rows.some((r) => r.employee) ? "withEmployee" : "accessOnly";
  const height = rows.some((r) => r.mayInvite || r.manage || r.employee) ? "actions" : "readOnly";
  const mayCreate = can(ctx, "users.create");

  return (
    <Page
      title="Team"
      back={{ href: "/", label: "Start" }}
      wide="full"
      action={mayCreate && <AddPersonButton />}
    >
      <div className="flex flex-col gap-3">
        <search>
          <form method="get" action="/team" className="flex max-w-xl gap-2">
            {role && <input type="hidden" name="rolle" value={role} />}
            <input
              key={query}
              name="q"
              type="search"
              aria-label="Person suchen"
              placeholder="Person suchen"
              defaultValue={query}
              maxLength={100}
              enterKeyHint="search"
              className={cn(compactInputClass, "min-w-0 flex-1")}
            />
            <Button type="submit" size="compact" variant="secondary" className="w-auto">
              Suchen
            </Button>
          </form>
        </search>
        <FilterTabs
          label="Rolle"
          active={role ?? "alle"}
          items={[
            { id: "alle", label: "Alle", href: href(), count: found.length },
            ...roles
              .filter((r) => all.some((m) => m.roleKey === r.key))
              .map((r) => ({
                id: r.key,
                label: r.label,
                href: href(r.key),
                count: found.filter((m) => m.roleKey === r.key).length,
              })),
          ]}
        />
      </div>
      <ContainerQuery>
        {rows.length === 0 ? (
          <EmptyState
            title={all.length === 0 ? "Noch keine Personen vorhanden." : "Niemand gefunden"}
            action={
              all.length > 0 && (
                <Link href="/team" className={actionLink}>
                  Alle anzeigen
                </Link>
              )
            }
          >
            {all.length > 0 && "Andere Schreibweise versuchen oder eine andere Rolle wählen."}
          </EmptyState>
        ) : (
          <div className={listSurface}>
            {/* Nur fürs Auge: jede Zeile trägt „Zugang“ und „WinWorker“ als eigene Überschrift. */}
            <div
              aria-hidden="true"
              className={cn(
                "hidden rounded-t-xl border-b border-line bg-surface-2 px-6 py-4 text-base font-semibold text-muted @desktop:grid",
                rowColumns[columns],
              )}
            >
              <span>Person und Rolle</span>
              <span>{rows.some((r) => r.disabled || r.hasLogin !== null) && "Zugang"}</span>
              {columns === "withEmployee" && <span>WinWorker</span>}
            </div>
            <RememberList path="/team">
              <ul aria-label="Personen im Team" className={listGap}>
                {rows.map((member, index) => (
                  <MemberRow
                    key={member.id}
                    member={member}
                    index={index}
                    columns={columns}
                    height={height}
                    href={`/team/${member.id}`}
                  />
                ))}
              </ul>
            </RememberList>
          </div>
        )}
      </ContainerQuery>
      {mayCreate && (
        <ContainerQuery>
          <section
            id={ADD_PERSON_SECTION_ID}
            aria-labelledby="person-hinzufuegen-titel"
            className="flex scroll-mt-20 flex-col gap-4 rounded-xl border border-line bg-surface p-4 @tablet:p-5.5 @desktop:gap-5 @desktop:p-7.5"
          >
            <h2
              id="person-hinzufuegen-titel"
              className="text-[1.375rem] leading-tight font-bold @tablet:text-2xl"
            >
              Person hinzufügen
            </h2>
            <CreateUserForm roles={assignable} />
          </section>
        </ContainerQuery>
      )}
    </Page>
  );
}
