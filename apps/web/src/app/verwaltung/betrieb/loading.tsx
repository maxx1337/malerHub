import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Betrieb" back={{ href: "/", label: "Start" }} shape="form" />;
}
