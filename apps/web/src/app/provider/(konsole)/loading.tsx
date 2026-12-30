import { Skeleton } from "@/components/skeleton";

/** Ladezustand der Konsole: Kopf, Hinweis, Kacheln, Tabelle (Rahmen bleibt stehen). */
export default function OperatorLoading() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-6">
      <span className="sr-only">Wird geladen …</span>
      <Skeleton className="h-10 w-64 rounded-xl" />
      <Skeleton className="h-20 w-full rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Skeleton className="h-32 rounded-xl xl:col-span-2" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}
