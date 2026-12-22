import { PageSkeleton, Skeleton, TableSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Baustellen" back={{ href: "/", label: "Start" }} wide>
      <div className="@container flex flex-col gap-4">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-12 w-2/3 rounded-xl xl:@site-table:hidden" />
        <div className="flex flex-col divide-y divide-line rounded-xl border border-line bg-surface xl:@site-table:hidden">
          {["a", "b", "c", "d"].map((key) => (
            <div key={key} className="flex flex-col gap-2 p-4">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-5 w-1/2" />
            </div>
          ))}
        </div>
        <TableSkeleton columns={6} visibility="xl:@site-table:block" />
      </div>
    </PageSkeleton>
  );
}
