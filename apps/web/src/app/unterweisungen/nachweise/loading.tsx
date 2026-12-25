import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Nachweise"
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
      shape="table"
      wide
    />
  );
}
