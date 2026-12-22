import { PageSkeleton, Skeleton } from "@/components/skeleton";
import { todayLabel } from "@/modules/today";

/** Karten in der Form von „Heute“, ohne Zahlen: nichts sieht nach „0 Aufgaben“ aus. */
export default function Loading() {
  return (
    <PageSkeleton title="Heute" subtitle={todayLabel()} wide>
      <Skeleton className="h-14 w-full rounded-xl md:hidden" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Skeleton className="h-64 rounded-xl md:col-span-2 xl:col-span-1" />
        <Skeleton className="h-48 rounded-xl xl:h-64" />
        <Skeleton className="h-48 rounded-xl xl:col-span-2" />
      </div>
    </PageSkeleton>
  );
}
