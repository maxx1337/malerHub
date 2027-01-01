"use client";
import { SlidersHorizontal } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui";

/**
 * Filter am Handy hinter einem Knopf, damit die Liste oben steht; ab Tablet immer sichtbar.
 * Mit gesetzten Filtern (`active`) ist das Feld offen.
 */
export function FilterPanel({
  active,
  className,
  children,
}: {
  active: number;
  className?: string | false;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(active > 0);
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <Button
        type="button"
        variant="secondary"
        className="md:hidden"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal aria-hidden="true" className="size-5 shrink-0" />
        {active > 0 ? `Filter (${active})` : "Filter"}
      </Button>
      <div id={id} className={cn(!open && "max-md:hidden")}>
        {children}
      </div>
    </div>
  );
}
