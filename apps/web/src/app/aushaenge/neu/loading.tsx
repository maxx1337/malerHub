import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Neuer Aushang" back={{ href: "/aushaenge", label: "Aushänge" }} shape="form" />;
}
