import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Unterweisungen" back={{ href: "/", label: "Start" }} shape="list" />;
}
