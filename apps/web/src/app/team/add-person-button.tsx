"use client";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { ADD_PERSON_NAME_ID, ADD_PERSON_SECTION_ID } from "./create-user-fields";

/** Führt zum Formular am Ende der Seite und setzt den Fokus auf „Name“. */
export function AddPersonButton() {
  return (
    <Button
      size="compact"
      className="w-auto text-[0.9375rem] md:text-base"
      onClick={() => {
        // Fokus sofort (iOS öffnet die Tastatur nur direkt nach dem Tippen), dann erst scrollen.
        document.getElementById(ADD_PERSON_NAME_ID)?.focus({ preventScroll: true });
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        document
          .getElementById(ADD_PERSON_SECTION_ID)
          ?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      }}
    >
      <Plus aria-hidden="true" className="size-5 shrink-0" />
      Person hinzufügen
    </Button>
  );
}
