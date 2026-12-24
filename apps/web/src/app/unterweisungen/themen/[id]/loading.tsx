import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Thema" back={{ href: "/unterweisungen/themen", label: "Themen" }} shape="form" />
  );
}
