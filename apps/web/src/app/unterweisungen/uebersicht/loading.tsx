import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Übersicht"
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
      shape="table"
      wide
    />
  );
}
