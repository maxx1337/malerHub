import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Rechte" back={{ href: "/", label: "Start" }} shape="list" wide />;
}
