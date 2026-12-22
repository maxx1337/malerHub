import { useId } from "react";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";

/** Abschnitt als Karte mit Überschrift (Mein Konto, Dieses Handy). */
export function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}>
      <h2 id={id} className="text-xl font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}
