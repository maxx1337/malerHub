import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Neue Meldung" back={{ href: "/", label: "Start" }} shape="form" />;
}
