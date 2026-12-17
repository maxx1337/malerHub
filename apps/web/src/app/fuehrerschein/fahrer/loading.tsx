import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Fahrer und Einstellungen"
      back={{ href: "/fuehrerschein", label: "Führerscheinkontrolle" }}
      shape="form"
    />
  );
}
