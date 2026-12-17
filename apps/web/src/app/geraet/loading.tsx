import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Dieses Handy" back={{ href: "/", label: "Start" }} shape="detail" />;
}
