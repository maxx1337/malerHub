import type { Metadata } from "next";

/** Die Provider-Oberfläche gehört zu keinem Betrieb: Seitentitel immer mit „MalerHub Provider“. */
export const metadata: Metadata = {
  title: { default: "MalerHub Provider", template: "%s – MalerHub Provider" },
};

export default function ProviderLayout({ children }: { children: React.ReactNode }) {
  return children;
}
