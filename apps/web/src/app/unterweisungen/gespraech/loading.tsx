import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Gespräche"
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
      shape="form"
    />
  );
}
