import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Baustellen" back={{ href: "/", label: "Start" }} shape="table" wide />;
}
