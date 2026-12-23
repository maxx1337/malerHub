"use client";
import { Link, TabletSmartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, LinkButton } from "@/components/ui";
import type { InviteResult } from "./actions";

const shareText = ({ url, appName }: InviteResult) =>
  `Hier ist Ihr Zugang zur App ${appName}. Link öffnen und Anmeldung einrichten (24 Stunden gültig): ${url}`;

/** Zugangsaktion unter dem Status: erster Einladungslink oder weiteres Gerät. */
export function InviteButton({
  hasLogin,
  busy,
  onClick,
}: {
  hasLogin: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  const Icon = hasLogin ? TabletSmartphone : Link;
  return (
    <Button
      size="compact"
      variant={hasLogin ? "outline" : "tonal"}
      className="min-h-12 @desktop:w-auto"
      busy={busy}
      onClick={onClick}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      {busy ? "Link wird erstellt …" : hasLogin ? "Weiteres Gerät einladen" : "Einladungslink erstellen"}
    </Button>
  );
}

/** Fertiger Einladungslink (nur jetzt sichtbar): QR-Code, WhatsApp, Kopieren. */
export function InviteShare({ invite, displayName }: { invite: InviteResult; displayName: string }) {
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLElement>(null);
  // Der auslösende Knopf ist weg: Fokus auf das Ergebnis, sonst fällt er an den Seitenanfang.
  useEffect(() => panel.current?.focus(), []);
  const until = new Date(invite.expiresAt).toLocaleString("de-DE", {
    dateStyle: "short",
    timeStyle: "short",
  });
  return (
    <section
      ref={panel}
      aria-label={`Einladung für ${displayName}`}
      tabIndex={-1}
      className="flex scroll-my-24 flex-col gap-3 rounded-lg bg-surface-2 p-3 outline-none"
    >
      <p className="text-base">
        Einladung für <strong>{displayName}</strong>, gültig bis {until} Uhr, nur einmal nutzbar. QR-Code mit
        der Handy-Kamera scannen oder Link per WhatsApp schicken.
      </p>
      {/* biome-ignore lint/performance/noImgElement: QR-Code als Data-URL, kein Bild-Optimieren nötig */}
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(invite.qrSvg)}`}
        alt="QR-Code mit dem Einladungslink"
        className="mx-auto aspect-square w-64 max-w-full bg-surface"
      />
      <LinkButton
        size="compact"
        className="min-h-14"
        href={`https://wa.me/?text=${encodeURIComponent(shareText(invite))}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Per WhatsApp senden
      </LinkButton>
      <Button
        size="compact"
        variant="outline"
        className="min-h-12"
        onClick={async () => {
          await navigator.clipboard.writeText(invite.url);
          setCopied(true);
        }}
      >
        {copied ? "Link kopiert ✓" : "Link kopieren"}
      </Button>
      <input
        readOnly
        value={invite.url}
        aria-label="Einladungslink"
        data-testid="invite-url"
        className="min-h-12 w-full rounded-lg border border-line-strong bg-surface px-3 text-base"
        onFocus={(e) => e.currentTarget.select()}
      />
    </section>
  );
}
