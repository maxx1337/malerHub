import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Rückfragen"
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
      shape="list"
    />
  );
}
