"use client";
import { Drawer } from "@base-ui/react/drawer";
import { Menu } from "@base-ui/react/menu";
import { Tooltip } from "@base-ui/react/tooltip";
import { Ellipsis, LoaderCircle, type LucideIcon } from "lucide-react";
import { Fragment, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

export type ActionMenuItem = {
  label: string;
  onSelect: () => void;
  /** `danger` für Löschen und Sperren. */
  tone?: "default" | "danger";
  disabled?: boolean;
  /** Trennlinie davor, z. B. vor einer Aktion mit schweren Folgen. */
  separated?: boolean;
};

const TABLET = "(min-width: 768px)";
const subscribe = (notify: () => void) => {
  const query = window.matchMedia(TABLET);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

/** Ab Tablet (768 px). Auf dem Server und vor dem Einblenden gilt „Handy“. */
export function useIsTablet(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(TABLET).matches,
    () => false,
  );
}

const trigger =
  "inline-flex min-h-12 items-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-lg font-semibold hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent";
const iconTrigger =
  "inline-flex size-12 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg hover:border-line-strong hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent";
const itemClass = (tone: ActionMenuItem["tone"]) =>
  cn(
    "flex min-h-12 w-full cursor-pointer items-center rounded-lg px-3 text-left text-lg font-semibold outline-none data-disabled:opacity-60 data-highlighted:bg-surface-2 focus-visible:bg-surface-2",
    tone === "danger" && "text-danger",
  );

/**
 * Aktionen zu einem Eintrag (docs/design.md, Layout-Stufen): am Handy ein Bottom-Sheet mit großen
 * Zeilen, ab Tablet ein Menü am Knopf. Die Aktion läuft erst nach dem Schließen, damit ein
 * folgender Dialog den Fokus bekommt. Rückfragen über `ConfirmDialog`.
 */
export function ActionMenu({
  label,
  title,
  items,
  iconOnly = false,
  busy = false,
  icon = Ellipsis,
}: {
  /** Beschriftung des Knopfes, z. B. „Aktionen“ (bei `iconOnly` als Tooltip). */
  label: string;
  /** Überschrift des Sheets und Name für Screenreader, z. B. „Aktionen für Alex Muster“. */
  title: string;
  items: ActionMenuItem[];
  /** Nur drei Punkte (48 px) für dichte Listen; der Name kommt aus `title`. */
  iconOnly?: boolean;
  /** Eine Aktion aus dem Menü läuft: der Knopf zeigt es an. */
  busy?: boolean;
  /** Eigenes Symbol, wenn alle Einträge demselben Zweck dienen (z. B. Wecker). Drei Punkte heißen „mehr“. */
  icon?: LucideIcon;
}) {
  const tablet = useIsTablet();
  const Icon = busy ? LoaderCircle : icon;
  const content = (
    <>
      <Icon
        aria-hidden="true"
        className={cn(iconOnly ? "size-6" : "size-5", busy && "animate-spin motion-reduce:animate-none")}
      />
      {!iconOnly && label}
    </>
  );
  const triggerProps = {
    className: iconOnly ? iconTrigger : trigger,
    "aria-label": title,
    "aria-busy": busy || undefined,
  };
  if (tablet) {
    return (
      <Menu.Root>
        {iconOnly ? (
          <Tooltip.Root>
            <Tooltip.Trigger render={<Menu.Trigger {...triggerProps} />}>{content}</Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Positioner sideOffset={6} className="z-40">
                <Tooltip.Popup className="rounded-lg bg-fg px-3 py-1.5 text-base text-bg shadow-float">
                  {label}
                </Tooltip.Popup>
              </Tooltip.Positioner>
            </Tooltip.Portal>
          </Tooltip.Root>
        ) : (
          <Menu.Trigger {...triggerProps}>{content}</Menu.Trigger>
        )}
        <Menu.Portal>
          <Menu.Positioner sideOffset={8} align={iconOnly ? "end" : "start"} className="z-40">
            <Menu.Popup
              aria-label={title}
              className="max-w-[calc(100vw-2rem)] min-w-64 rounded-xl border border-line bg-surface p-2 shadow-float outline-none"
            >
              {items.map((item) => (
                <Fragment key={item.label}>
                  {item.separated && <Menu.Separator className="my-2 border-t border-line" />}
                  <Menu.Item
                    disabled={item.disabled}
                    onClick={item.onSelect}
                    className={itemClass(item.tone)}
                  >
                    {item.label}
                  </Menu.Item>
                </Fragment>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    );
  }
  return (
    <Drawer.Root>
      <Drawer.Trigger {...triggerProps}>{content}</Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-30 min-h-dvh bg-black opacity-[calc(0.4*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[240ms] data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0 motion-reduce:transition-none" />
        <Drawer.Viewport className="fixed inset-0 z-30 flex items-end justify-center">
          <Drawer.Popup className="max-h-[85svh] w-full overflow-y-auto overscroll-contain rounded-t-xl bg-surface px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-float outline-none [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)] data-swiping:select-none motion-reduce:transition-none">
            <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
            <Drawer.Title className="px-2 pb-2 text-xl font-bold">{title}</Drawer.Title>
            <ul className="flex flex-col gap-1">
              {items.map((item) => (
                <li key={item.label} className={cn(item.separated && "mt-2 border-t border-line pt-2")}>
                  <Drawer.Close
                    disabled={item.disabled}
                    onClick={item.onSelect}
                    className={cn(itemClass(item.tone), "min-h-14")}
                  >
                    {item.label}
                  </Drawer.Close>
                </li>
              ))}
            </ul>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
