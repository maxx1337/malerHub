import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Personen" back={{ href: "/unterweisungen/themen", label: "Themen" }} shape="form" />
  );
}
