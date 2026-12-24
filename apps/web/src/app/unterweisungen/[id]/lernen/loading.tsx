import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Lernpaket"
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
      shape="detail"
      wide
    />
  );
}
