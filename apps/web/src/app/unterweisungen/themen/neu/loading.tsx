import { PageSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Neues Thema"
      back={{ href: "/unterweisungen/themen", label: "Themen" }}
      shape="form"
    />
  );
}
