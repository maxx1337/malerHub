import { Check, CheckCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Lesehäkchen wie in Messengern: ein Haken = gesendet, zwei graue = teilweise gesehen, zwei farbige = gesehen.
 * Die Bedeutung steht immer auch als Text da (`label` für Screenreader, `children` sichtbar), nie nur als Farbe.
 */
export function ReadReceipt({
  state,
  label,
  children,
}: {
  state: "sent" | "partly" | "seen";
  /** Ganzer Satz für Screenreader und als Hinweis beim Überfahren. */
  label: string;
  children: React.ReactNode;
}) {
  const Icon = state === "sent" ? Check : CheckCheck;
  return (
    <span title={label} className="inline-flex items-center gap-1 text-base text-muted">
      <Icon
        aria-hidden="true"
        className={cn("size-5 shrink-0", state === "seen" && "text-info")}
        strokeWidth={2.5}
      />
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{children}</span>
    </span>
  );
}
