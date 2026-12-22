"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Notice } from "@/components/ui";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";
import { AccessStatus } from "./access-status";
import { type ActionResult, createInviteAction, type InviteResult } from "./actions";
import { rowColumns, rowHeight, rowSurface } from "./list-layout";
import { InviteButton, InviteShare } from "./member-access";
import { type EmployeeLinkState, MemberEmployee } from "./member-employee";
import { type MemberManage, MemberMenu } from "./member-menu";
import { safeAction } from "./safe-action";

/** Aktion zu einer Person ausführen; Meldung erscheint an der Person. */
export type RunAction = (action: () => Promise<ActionResult>, success: string) => void;

export interface MemberRowData {
  id: string;
  displayName: string;
  roleKey: string;
  roleLabel: string;
  disabled: boolean;
  /** `null`: die angemeldete Person darf den Zugang nicht sehen. */
  hasLogin: boolean | null;
  /** Einladen und Zurücksetzen erlaubt (Recht, Rolle der Person, nicht gesperrt). */
  mayInvite: boolean;
  manage: MemberManage | null;
  /** `null`: kein WinWorker-Bereich für diese Person. */
  employee: EmployeeLinkState | null;
}

const avatarTones = [
  "bg-avatar-1-subtle text-avatar-1",
  "bg-avatar-2-subtle text-avatar-2",
  "bg-avatar-3-subtle text-avatar-3",
] as const;

function MemberIdentity({ name, role, index }: { name: string; role: string; index: number }) {
  return (
    <div className="flex min-w-0 items-center gap-3 @tablet:gap-3.5">
      {/* Farbe ohne Bedeutung, nur zum Unterscheiden benachbarter Einträge. */}
      <span
        aria-hidden="true"
        className={cn(
          "flex size-[2.625rem] shrink-0 items-center justify-center rounded-full text-base font-semibold @tablet:size-[2.875rem]",
          avatarTones[index % avatarTones.length],
        )}
      >
        {initials(name)}
      </span>
      <div className="min-w-0 hyphens-auto [overflow-wrap:anywhere]">
        <h2 className="text-[1.0625rem] leading-snug font-semibold @tablet:text-lg @tablet:leading-snug">
          {name}
        </h2>
        <p className="text-[0.9375rem] leading-snug text-muted">{role}</p>
      </div>
    </div>
  );
}

const sectionTitle = "text-[0.9375rem] font-semibold @tablet:text-base @desktop:sr-only";

/** Eine Person der Teamliste: Karte (Handy, Tablet) oder Zeile (Desktop), siehe `list-layout.ts`. */
export function MemberRow({
  member: m,
  index,
  columns,
  height,
}: {
  member: MemberRowData;
  index: number;
  columns: keyof typeof rowColumns;
  height: keyof typeof rowHeight;
}) {
  const [invite, setInvite] = useState<InviteResult | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [inviting, startInvite] = useTransition();
  const [running, startRun] = useTransition();
  const busy = inviting || running;

  // Eine neue Rolle sortiert die Person um: sie soll im Blick bleiben.
  const row = useRef<HTMLLIElement>(null);
  const shownRole = useRef(m.roleKey);
  useEffect(() => {
    if (shownRole.current === m.roleKey) return;
    shownRole.current = m.roleKey;
    row.current?.scrollIntoView({ block: "nearest" });
  }, [m.roleKey]);

  const createInvite = () =>
    startInvite(async () => {
      setMessage(null);
      const res = await safeAction(() => createInviteAction(m.id));
      if (res.ok) setInvite(res.data);
      else setMessage({ tone: "error", text: res.message });
    });

  const run: RunAction = (action, success) =>
    startRun(async () => {
      setMessage(null);
      const res = await safeAction(action);
      // Sperren und Zurücksetzen machen offene Links ungültig: nicht weiter anzeigen.
      if (res.ok) setInvite(null);
      setMessage(res.ok ? { tone: "success", text: success } : { tone: "error", text: res.message });
    });

  const showAccess = m.disabled || m.hasLogin !== null;
  const openInvite = m.mayInvite ? invite : null;

  return (
    <li
      ref={row}
      data-invite={openInvite ? "" : undefined}
      className={cn(
        "group/row grid scroll-mt-20 scroll-mb-24 grid-cols-1 @tablet:grid-cols-2",
        rowSurface,
        rowColumns[columns],
        rowHeight[height],
        openInvite ? "@desktop:items-start" : "@desktop:items-center",
      )}
    >
      <div
        className={cn(
          "col-span-full row-start-1 @desktop:col-span-1 @desktop:col-start-1",
          // Platz für den Menüknopf in der Ecke der Karte.
          "min-h-11 pr-14 @desktop:min-h-0 @desktop:pr-0",
          (showAccess || m.employee) && "border-b border-line pb-3.5 @desktop:border-0 @desktop:pb-0",
        )}
      >
        <MemberIdentity name={m.displayName} role={m.roleLabel} index={index} />
      </div>

      {showAccess && (
        <div
          className={cn(
            "flex min-w-0 flex-col gap-2.5 pt-3.5 @tablet:gap-3 @tablet:pt-4 @desktop:gap-2.5 @desktop:col-span-1 @desktop:col-start-2 @desktop:row-start-1 @desktop:p-0",
            m.employee ? "@tablet:pr-5" : "@tablet:col-span-full",
          )}
        >
          <div className="flex items-start justify-between gap-3 @tablet:flex-col @tablet:justify-start @tablet:gap-2">
            <h3 className={cn(sectionTitle, "pt-0.5 @tablet:pt-0")}>Zugang</h3>
            <AccessStatus disabled={m.disabled} hasLogin={m.hasLogin} />
          </div>
          {m.mayInvite && !openInvite && (
            <div className="mt-auto">
              <InviteButton hasLogin={m.hasLogin === true} busy={busy} onClick={createInvite} />
            </div>
          )}
          {openInvite && <InviteShare invite={openInvite} displayName={m.displayName} />}
        </div>
      )}

      {m.employee && (
        <div
          className={cn(
            "mt-4 flex min-w-0 flex-col gap-2.5 border-t border-line pt-3.5 @tablet:gap-3 @desktop:gap-2.5",
            "@tablet:border-t-0 @tablet:border-l @tablet:pt-0 @tablet:pl-5",
            "@desktop:col-start-3 @desktop:row-start-1 @desktop:m-0 @desktop:border-0 @desktop:p-0",
          )}
        >
          <h3 className={cn(sectionTitle, "-mb-1.5 @tablet:-mb-1")}>WinWorker</h3>
          <MemberEmployee userId={m.id} displayName={m.displayName} {...m.employee} />
        </div>
      )}

      {message && (
        <div className="col-span-full mt-4 text-base">
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      )}

      {/* Im DOM zuletzt (Tab-Reihenfolge der Zeile), in Karten oben rechts. */}
      <div className="col-span-full row-start-1 self-start justify-self-end @desktop:col-span-1 @desktop:-col-start-2 @desktop:self-auto">
        <MemberMenu
          userId={m.id}
          displayName={m.displayName}
          roleKey={m.roleKey}
          disabled={m.disabled}
          manage={m.manage}
          mayReset={m.mayInvite && m.hasLogin === true}
          busy={running}
          run={run}
        />
      </div>
    </li>
  );
}
