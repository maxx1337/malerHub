"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Aufklappbarer Eintrag der Büro-Liste (natives `<details>`: Tastatur, Screenreader und Suche im Browser
 * funktionieren ohne eigenes Zutun). Der offene Eintrag steht als `?m=` in der Adresse, damit Neuladen und
 * Zurück (z. B. vom Foto) ihn wieder zeigen. Aktualisierungen vom Server klappen nichts zu.
 */
export function EntryDetails({
  id,
  status,
  selected,
  summary,
  children,
}: {
  id: string;
  /** Reiter, in dem der Eintrag steht: kommt mit in die Adresse, damit er nach einem Statuswechsel bleibt. */
  status: string;
  /** In der Adresse gewählt (`?m=`): aufgeklappt und bei Bedarf ins Bild geholt. */
  selected: boolean;
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(selected);

  // Beim Laden und wenn ein Link einen anderen Eintrag wählt. Selbst aufgeklappt: nicht springen.
  const revealed = useRef(false);
  useEffect(() => {
    if (!selected) {
      revealed.current = false;
      return;
    }
    if (revealed.current) return;
    revealed.current = true;
    setOpen(true);
    // Kam der Link ohne Reiter, jetzt festhalten: sonst spränge die Seite nach „In Arbeit nehmen“ um.
    const url = new URL(window.location.href);
    if (!url.searchParams.has("status") && url.searchParams.has("m")) {
      url.searchParams.set("status", status);
      window.history.replaceState(null, "", url);
    }
    // Nur springen, wenn der Eintrag unter dem Bildrand liegt und noch niemand gescrollt hat. Sonst rutscht
    // die Seite beim Hydrieren unter dem Finger weg, und der Tipp auf „Erledigt“ geht verloren.
    const top = ref.current?.getBoundingClientRect().top ?? 0;
    if (window.scrollY === 0 && top > window.innerHeight / 2) ref.current?.scrollIntoView({ block: "start" });
  }, [selected, status]);

  function toggle(next: boolean) {
    setOpen(next);
    const url = new URL(window.location.href);
    if (next) {
      revealed.current = true;
      url.searchParams.set("m", id);
      url.searchParams.set("status", status);
    } else if (url.searchParams.get("m") === id) {
      url.searchParams.delete("m");
    } else {
      return;
    }
    window.history.replaceState(null, "", url);
  }

  return (
    <details
      ref={ref}
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) toggle(event.currentTarget.open);
      }}
      className="group scroll-mt-4"
    >
      {summary}
      {children}
    </details>
  );
}
