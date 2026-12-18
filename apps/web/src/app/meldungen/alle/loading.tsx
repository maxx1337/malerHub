import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Meldungen" back={{ href: "/", label: "Start" }} shape="list" wide />;
}
