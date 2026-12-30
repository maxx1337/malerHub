import { PageSkeleton } from "@/components/skeleton";

// Ohne Rahmen und ohne Serverdaten: diese Seite speichert der Service Worker (ADR 0026).
export default function Loading() {
  return (
    <PageSkeleton title="Neue Meldung" back={{ href: "/", label: "Heute" }} shape="form" shell={false} />
  );
}
