import type { Metadata } from "next";

/** Die Betreiber-Oberfläche gehört zu keinem Betrieb: Seitentitel immer mit „MalerHub Betreiber“. */
export const metadata: Metadata = {
  title: { default: "MalerHub Betreiber", template: "%s – MalerHub Betreiber" },
};

export default function BetreiberLayout({ children }: { children: React.ReactNode }) {
  return children;
}
