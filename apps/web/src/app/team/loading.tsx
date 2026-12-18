import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Team" back={{ href: "/", label: "Start" }} shape="list" wide />;
}
