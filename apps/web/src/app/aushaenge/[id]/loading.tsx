import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Aushang bearbeiten" back={{ href: "/aushaenge", label: "Aushänge" }} shape="form" />
  );
}
