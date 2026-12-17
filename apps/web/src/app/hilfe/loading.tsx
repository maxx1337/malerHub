import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Hilfe" back={{ href: "/", label: "Start" }} shape="list" />;
}
