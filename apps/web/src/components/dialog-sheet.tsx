"use client";
import { Dialog } from "@base-ui/react/dialog";
import { Button } from "@/components/ui";

/**
 * Dialog nach docs/design.md: am Handy ein Bottom-Sheet, ab Tablet ein Dialog in der Mitte. Ein DOM,
 * nur die Klassen wechseln (keine Weiche nach Gerät). Fokus, Escape und Hintergrundsperre kommen von
 * Base UI.
 */
export function DialogSheet({
  open,
  onOpenChange,
  title,
  description,
  onClosed,
  finalFocus,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Nach dem Schließen (Animation fertig, Seite wieder bedienbar). */
  onClosed?: () => void;
  /** Wohin der Fokus nach dem Schließen geht (Standard: zurück zum Auslöser). */
  finalFocus?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 min-h-dvh bg-black/40 transition-opacity duration-[160ms] data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
        <Dialog.Popup
          finalFocus={finalFocus}
          className="fixed inset-x-0 bottom-0 z-40 max-h-[85svh] overflow-y-auto overscroll-contain rounded-t-xl bg-surface px-5 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-float outline-none transition-transform duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full md:inset-auto md:top-1/2 md:left-1/2 md:w-full md:max-w-md md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:pb-6 md:duration-[160ms] md:data-ending-style:translate-y-[-50%] md:data-ending-style:opacity-0 md:data-starting-style:translate-y-[-50%] md:data-starting-style:opacity-0 motion-reduce:transition-none"
        >
          <Dialog.Title className="text-xl font-bold">{title}</Dialog.Title>
          {description && (
            <Dialog.Description className="mt-2 text-lg text-muted">{description}</Dialog.Description>
          )}
          <div className="mt-4 flex flex-col gap-3">{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Rückfrage vor etwas, das schwer rückgängig zu machen ist. Der Knopf trägt das Verb der Aktion. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  danger = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  danger?: boolean;
}) {
  return (
    <DialogSheet open={open} onOpenChange={onOpenChange} title={title} description={description}>
      <Button
        variant={danger ? "danger" : "primary"}
        onClick={() => {
          onOpenChange(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
      <Button variant="secondary" onClick={() => onOpenChange(false)}>
        Abbrechen
      </Button>
    </DialogSheet>
  );
}
