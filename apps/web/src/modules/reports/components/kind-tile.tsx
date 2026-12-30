import type { ReportKind, ReportStatus } from "@malerhub/db";
import {
  CircleCheck,
  CircleDot,
  CircleEllipsis,
  Construction,
  Hammer,
  Layers,
  type LucideIcon,
  PaintBucket,
  ShieldAlert,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { IconTile, type IconTileTone } from "@/components/icon-tile";
import { StatusChip, type StatusTone } from "@/components/status-chip";
import { STATUS_LABEL } from "../domain";

/**
 * Icon je Art. Farbe mit Bedeutung statt bunt: rot = etwas ist kaputt, gelb = Frist gegenüber dem
 * Auftraggeber (`NOTICE_KINDS`), sonst neutral. Der Name der Art steht immer als Text daneben.
 */
const KIND_ICON: Record<ReportKind, { icon: LucideIcon; tone: IconTileTone }> = {
  material: { icon: PaintBucket, tone: "neutral" },
  defect: { icon: TriangleAlert, tone: "danger" },
  damage: { icon: Zap, tone: "danger" },
  concern: { icon: ShieldAlert, tone: "warning" },
  obstruction: { icon: Construction, tone: "warning" },
  extra: { icon: Layers, tone: "warning" },
  other: { icon: CircleEllipsis, tone: "neutral" },
};

export function KindTile({ kind }: { kind: ReportKind }) {
  return <IconTile {...KIND_ICON[kind]} />;
}

const STATUS_CHIP: Record<ReportStatus, { icon: LucideIcon; tone: StatusTone }> = {
  open: { icon: CircleDot, tone: "wait" },
  in_progress: { icon: Hammer, tone: "info" },
  done: { icon: CircleCheck, tone: "ok" },
};

/** Status als Plakette. `children` ersetzt den Text, z. B. „Erledigt am …“. */
export function ReportStatusChip({ status, children }: { status: ReportStatus; children?: React.ReactNode }) {
  return <StatusChip {...STATUS_CHIP[status]}>{children ?? STATUS_LABEL[status]}</StatusChip>;
}
