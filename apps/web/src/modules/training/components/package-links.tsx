import { ExternalLink } from "lucide-react";
import { actionLink } from "@/lib/card";
import { cn } from "@/lib/utils";
import type { FreePackage } from "../free-packages";

/** Links zu kostenlosen Lernpaketen beim Anbieter. Der Betrieb lädt selbst herunter und hier wieder hoch. */
export function PackageLink({ item }: { item: FreePackage }) {
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className={cn(actionLink, "gap-2")}>
      <span>
        {item.title} (ZIP, {item.megabytes} MB)
      </span>
      <ExternalLink aria-label="öffnet in neuem Fenster" className="size-5 shrink-0" />
    </a>
  );
}
