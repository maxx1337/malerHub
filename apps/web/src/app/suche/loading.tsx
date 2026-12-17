import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Suchen" back={{ href: "/", label: "Start" }} shape="list" />;
}
