import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Baustelle" back={{ href: "/baustellen", label: "Baustellen" }} shape="detail" />
  );
}
