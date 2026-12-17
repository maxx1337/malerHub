import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Protokoll" back={{ href: "/", label: "Start" }} shape="table" wide />;
}
