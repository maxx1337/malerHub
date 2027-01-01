import { TriangleAlert } from "lucide-react";
import { LinkButton } from "@/components/ui";
import { formatDay, missingClasses } from "../domain";
import { attentionReasons, chipState, issueLabel } from "../overview-view";
import type { MyCheck } from "../service";
import { StateChip } from "./state-chip";

/** Kurzer Text zum eigenen Stand, passend zum Chip daneben. */
function detail({ check, latestApproved }: MyCheck): string {
  if (check?.state === "rejected" && check.rejectionReason) {
    return `Die letzten Fotos wurden abgelehnt: „${check.rejectionReason}“.`;
  }
  if (check?.state === "overdue") return "Die Kontrolle ist überfällig. Bitte jetzt fotografieren.";
  if (check?.state === "submitted") return "Ihre Fotos sind angekommen. Das Büro prüft sie.";
  if (check) return "Bitte Vorder- und Rückseite fotografieren.";
  return latestApproved
    ? `Zuletzt geprüft am ${formatDay(latestApproved.checkedOn)}. Die nächste Kontrolle kommt automatisch.`
    : "Die Kontrolle kommt automatisch.";
}

/**
 * Eigener Führerschein für Büro und Geschäftsführung: oben auf der Seite, damit der eigene Stand
 * ohne Scrollen sichtbar ist. Das Fotografieren selbst steht unter der Fahrerliste (`targetId`).
 */
export function OwnSummary({ mine, targetId }: { mine: MyCheck; targetId: string }) {
  const { check, latestApproved } = mine;
  const state = check?.state ?? (latestApproved ? "approved" : "none");
  const todo = check !== null && check.state !== "submitted";
  const status = {
    missingClasses: latestApproved ? missingClasses(mine.requiredClasses, latestApproved.licenseClasses) : [],
    expiresSoon: mine.expiresSoon,
    latestApproved,
  };
  const reasons = attentionReasons(status);

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 md:p-6"
      aria-labelledby="mein-stand-titel"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="mein-stand-titel" className="text-xl font-bold">
          Mein Führerschein
        </h2>
        <StateChip state={chipState({ state, latestApproved })} issue={issueLabel(status)} short />
      </div>
      <p className="text-base">{detail(mine)}</p>
      <Reasons reasons={reasons} />
      {todo && (
        <LinkButton href={`#${targetId}`} className="sm:w-auto sm:self-start">
          Jetzt fotografieren
        </LinkButton>
      )}
    </section>
  );
}

/** Gründe mit Icon und Text in Warnfarbe (Status nie nur über Farbe). Ohne Gründe nichts. */
export function Reasons({ reasons }: { reasons: string[] }) {
  if (reasons.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-base font-semibold text-danger">
      {reasons.map((reason) => (
        <li key={reason} className="flex items-start gap-2">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" strokeWidth={2} />
          <span>{reason}</span>
        </li>
      ))}
    </ul>
  );
}
