"use client";
import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { Button, LinkButton, Notice } from "@/components/ui";
import { createInviteAction, type InviteResult, resetLoginAction } from "./actions";

const shareText = (url: string) =>
  `Hier ist Ihr Zugang zur MalerHub-App. Link öffnen und Anmeldung einrichten (24 Stunden gültig): ${url}`;

export function MemberActions({
  userId,
  displayName,
  hasLogin,
}: {
  userId: string;
  displayName: string;
  hasLogin: boolean;
}) {
  const [invite, setInvite] = useState<InviteResult | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, startTransition] = useTransition();

  const createInvite = () =>
    startTransition(async () => {
      setMessage(null);
      const res = await createInviteAction(userId);
      if (res.ok) setInvite(res.data);
      else setMessage({ tone: "error", text: res.message });
    });

  const resetLogin = () =>
    startTransition(async () => {
      const res = await resetLoginAction(userId);
      setMessage(
        res.ok
          ? { tone: "success", text: "Zugang entfernt. Jetzt einen neuen Einladungslink erstellen." }
          : { tone: "error", text: res.message },
      );
    });

  return (
    <div className="mt-3 flex flex-col gap-3">
      {!invite && (
        <Button variant="secondary" onClick={createInvite} disabled={pending}>
          {hasLogin ? "Weiteres Gerät einladen" : "Einladungslink erstellen"}
        </Button>
      )}
      {invite && <InviteShare invite={invite} displayName={displayName} />}
      {hasLogin && (
        <Button variant="danger" onClick={() => setConfirmReset(true)} disabled={pending}>
          Zugang zurücksetzen (Handy verloren)
        </Button>
      )}
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Zugang zurücksetzen?"
        description={`Der Zugang von ${displayName} wird auf allen Geräten entfernt.`}
        confirmLabel="Zugang zurücksetzen"
        danger
        onConfirm={resetLogin}
      />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}

function InviteShare({ invite, displayName }: { invite: InviteResult; displayName: string }) {
  const [copied, setCopied] = useState(false);
  const until = new Date(invite.expiresAt).toLocaleString("de-DE", {
    dateStyle: "short",
    timeStyle: "short",
  });
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface-2 p-3">
      <p className="text-base">
        Einladung für <strong>{displayName}</strong>, gültig bis {until} Uhr, nur einmal nutzbar. QR-Code mit
        der Handy-Kamera scannen oder Link per WhatsApp schicken.
      </p>
      {/* biome-ignore lint/performance/noImgElement: QR-Code als Data-URL, kein Bild-Optimieren nötig */}
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(invite.qrSvg)}`}
        alt="QR-Code mit dem Einladungslink"
        className="mx-auto aspect-square w-64 bg-surface"
      />
      <LinkButton
        href={`https://wa.me/?text=${encodeURIComponent(shareText(invite.url))}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Per WhatsApp senden
      </LinkButton>
      <Button
        variant="secondary"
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
        className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm"
        onFocus={(e) => e.currentTarget.select()}
      />
    </div>
  );
}
