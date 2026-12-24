import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Standardthemen" back={{ href: "/unterweisungen/themen", label: "Themen" }} />;
}
