import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Unterweisung"
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
      shape="detail"
    />
  );
}
