import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Person" back={{ href: "/team", label: "Team" }} shape="detail" />;
}
