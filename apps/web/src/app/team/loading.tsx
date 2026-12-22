import { ContainerQuery } from "@/components/list-detail";
import { PageSkeleton, Skeleton } from "@/components/skeleton";
import { cn } from "@/lib/utils";
import { listGap, listSurface, rowColumns, rowHeight, rowSurface } from "./list-layout";

const rows = ["a", "b", "c", "d", "e"];

export default function Loading() {
  return (
    <PageSkeleton title="Team" back={{ href: "/", label: "Start" }} wide="full">
      <ContainerQuery>
        <div className={listSurface}>
          <div className="hidden h-14 rounded-t-2xl border-b border-line bg-surface-2 @desktop:block" />
          <div className={listGap}>
            {rows.map((key) => (
              <div
                key={key}
                className={cn(
                  "grid grid-cols-1 gap-4 @desktop:items-center",
                  rowSurface,
                  rowColumns.withEmployee,
                  rowHeight.actions,
                )}
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="size-11 shrink-0 rounded-full" />
                  <div className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/3" />
                  </div>
                </div>
                <Skeleton className="h-19 w-full @desktop:w-56" />
                <Skeleton className="h-19 w-full @desktop:w-64" />
              </div>
            ))}
          </div>
        </div>
      </ContainerQuery>
    </PageSkeleton>
  );
}
