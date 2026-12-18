import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return <PageSkeleton title="WinWorker-Importe" back={{ href: "/", label: "Start" }} shape="list" wide />;
}
