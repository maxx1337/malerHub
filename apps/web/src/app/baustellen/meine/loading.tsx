import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Meine Woche" back={{ href: "/baustellen", label: "Baustellen" }} shape="list" />
  );
}
