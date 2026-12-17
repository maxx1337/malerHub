import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="Mein Konto" back={{ href: "/", label: "Start" }} shape="detail" />;
}
