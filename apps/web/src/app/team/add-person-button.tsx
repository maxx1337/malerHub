"use client";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button } from "@/components/ui";
import { CreateUserForm } from "./create-user-form";

/** „Person hinzufügen“: Formular im Dialog (Handy: Bottom-Sheet). Bleibt für weitere Personen offen. */
export function AddPersonButton({ roles }: { roles: { key: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={button} size="compact" className="min-h-12 w-auto" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" className="size-5 shrink-0" />
        Person hinzufügen
      </Button>
      <DialogSheet open={open} onOpenChange={setOpen} title="Person hinzufügen" returnFocus={button}>
        <CreateUserForm roles={roles} />
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Schließen
        </Button>
      </DialogSheet>
    </>
  );
}
