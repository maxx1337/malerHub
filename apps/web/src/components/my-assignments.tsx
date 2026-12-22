import { MapPin } from "lucide-react";
import Link from "next/link";
import { LinkButton, Notice } from "@/components/ui";
import { card, focusRing } from "@/lib/card";
import { cn } from "@/lib/utils";
import { type DayGroup, dayHeading, navigationUrl } from "@/modules/site-plan";
import type { MyWeek } from "@/server/my-sites";
import type { MyAssignment } from "@/server/site-plan";

/**
 * Eine eingeteilte Baustelle: Name, Adresse, große Knöpfe „Navigation starten“ und „Meldung“.
 * Ohne Straße gibt es keine Navigation (die Adresse bleibt dann beim Büro).
 */
export function AssignmentCard({ assignment, reportsOn }: { assignment: MyAssignment; reportsOn: boolean }) {
  const address = assignment.address;
  const city = address ? [address.postalCode, address.city].filter(Boolean).join(" ") : "";
  const line = address ? [address.street, city].filter(Boolean).join(", ") : "";
  const navigation = address ? navigationUrl(address) : null;
  return (
    <li className={cn(card, "flex min-w-0 flex-col gap-3 break-words p-4")}>
      <div>
        <p className="text-base font-semibold text-muted">Nr. {assignment.siteNumber}</p>
        <h3 className="text-xl font-bold">
          <Link
            href={`/baustellen/${assignment.siteId}`}
            className={cn("inline-flex min-h-12 items-center underline underline-offset-4", focusRing)}
          >
            {assignment.siteName}
          </Link>
        </h3>
        {line ? (
          <p className="mt-1 flex items-start gap-2 text-lg">
            <MapPin aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted" />
            <span>{line}</span>
          </p>
        ) : (
          <p className="mt-1 text-base text-muted">Adresse beim Büro erfragen.</p>
        )}
      </div>
      {(navigation || reportsOn) && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {navigation && (
            <LinkButton href={navigation} target="_blank" rel="noopener noreferrer" className="sm:w-auto">
              Navigation starten
            </LinkButton>
          )}
          {reportsOn && (
            <LinkButton
              href={`/meldungen/neu?baustelle=${assignment.siteId}`}
              variant="secondary"
              className="sm:w-auto"
            >
              Meldung
            </LinkButton>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * „Heute auf der Baustelle“ für die Startseite. Ohne Zuordnung zu einem Mitarbeiter bleibt der Bereich
 * unsichtbar (Hinweis steht unter „Meine Woche“), damit Betriebe ohne Einteilung nichts Leeres sehen.
 */
export function TodaySites({ week, reportsOn }: { week: MyWeek; reportsOn: boolean }) {
  if (week.status === "hidden" || week.status === "unlinked") return null;
  if (week.status === "error") {
    return (
      <Notice tone="error">Die Einteilung konnte nicht geladen werden. Bitte die Seite neu laden.</Notice>
    );
  }
  const today = week.range.from;
  const here = week.assignments.filter((a) => a.startDate <= today && a.endDate >= today);
  return (
    <section aria-labelledby="heute-baustelle" className="flex flex-col gap-3">
      <h2 id="heute-baustelle" className="text-xl font-bold">
        Heute auf der Baustelle
      </h2>
      {here.length === 0 ? (
        <p className="text-lg text-muted">Heute sind Sie auf keiner Baustelle eingeteilt.</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Heute auf der Baustelle">
          {here.map((a) => (
            <AssignmentCard key={a.id} assignment={a} reportsOn={reportsOn} />
          ))}
        </ul>
      )}
      <LinkButton href="/baustellen/meine" variant="secondary" className="md:w-auto md:self-start">
        Meine Woche
      </LinkButton>
    </section>
  );
}

/** Einteilung einer Woche, nach Tagen gruppiert. Heute steht oben und ist immer da. */
export function WeekDays({
  groups,
  today,
  reportsOn,
}: {
  groups: DayGroup<MyAssignment>[];
  today: string;
  reportsOn: boolean;
}) {
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.day} aria-labelledby={`tag-${group.day}`} className="flex flex-col gap-3">
          <h2 id={`tag-${group.day}`} className="text-xl font-bold">
            {dayHeading(group.day, today)}
          </h2>
          {group.items.length === 0 ? (
            <p className="text-lg text-muted">Keine Einteilung.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2" aria-label={dayHeading(group.day, today)}>
              {group.items.map((a) => (
                <AssignmentCard key={`${group.day}-${a.id}`} assignment={a} reportsOn={reportsOn} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
