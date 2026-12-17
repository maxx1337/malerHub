import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Führerschein prüfen"
      back={{ href: "/fuehrerschein", label: "Führerscheinkontrolle" }}
      shape="detail"
    />
  );
}
