"use client";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { cn } from "@/lib/utils";

const INTERVAL_MS = 60_000;

/**
 * Lädt die Serverdaten jede Minute neu, solange die Seite sichtbar ist, und beim Zurückkehren.
 * Dazu ein Knopf zum sofortigen Aktualisieren.
 */
export function OperatorRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    };
    const timer = setInterval(refresh, INTERVAL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  return (
    <button
      type="button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      className="inline-flex min-h-12 items-center gap-2 rounded-xl border-2 border-line-strong bg-surface px-4 text-lg font-semibold hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
    >
      <RefreshCw
        aria-hidden="true"
        className={cn("size-5", pending && "motion-safe:animate-spin")}
        strokeWidth={2}
      />
      {pending ? "Wird aktualisiert …" : "Aktualisieren"}
    </button>
  );
}
