import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Foto zur Meldung" back={{ href: "/meldungen", label: "Meldungen" }} shape="detail" />
  );
}
