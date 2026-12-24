import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Lernpaket"
      back={{ href: "/unterweisungen/themen", label: "Themen" }}
      shape="detail"
      wide
    />
  );
}
