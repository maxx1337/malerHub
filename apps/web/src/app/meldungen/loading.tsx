import { FormSkeleton, PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Neue Meldung" back={{ href: "/", label: "Start" }} wide>
      <div className="w-full max-w-[40rem]">
        <FormSkeleton />
      </div>
    </PageSkeleton>
  );
}
