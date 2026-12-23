/* biome-ignore-all lint/performance/noImgElement: fertig zugeschnittene PNGs aus /api/branding */
import { PaintRoller } from "lucide-react";
import type { Brand } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** Logo, Symbol und Name des Betriebs (Seitenleiste, Anmeldung, Einladung). */

const hasBrand = (brand: Brand) => brand.custom || Boolean(brand.logo) || Boolean(brand.icons);

/** Ersatz für das Symbol, z. B. „Fa“. */
export const initials = (name: string) => Array.from(name.trim()).slice(0, 2).join("");

/** Logos sind Rasterbilder: im Dunkeln auf heller Fläche, damit dunkle Logos lesbar bleiben. */
function Logo({
  logo,
  alt,
  className,
}: {
  logo: NonNullable<Brand["logo"]>;
  alt: string;
  className: string;
}) {
  return (
    <img
      src={logo.src}
      width={logo.width}
      height={logo.height}
      alt={alt}
      className={cn("w-auto rounded-lg bg-logo object-contain object-left p-1", className)}
    />
  );
}

function BrandSymbol({ src }: { src: string }) {
  return <img src={src} width={40} height={40} alt="" className="size-10 shrink-0 rounded-lg" />;
}

/** Kopf der Seitenleiste; eingeklappt nur Symbol oder Initialen. */
export function SidebarBrand({ brand, collapsed }: { brand: Brand; collapsed: boolean }) {
  const symbol = brand.icons?.["icon-192.png"];
  if (!hasBrand(brand)) {
    return (
      <p className="flex items-center gap-2 text-xl font-bold tracking-tight">
        <PaintRoller aria-hidden="true" className="size-7 shrink-0 text-accent" />
        <span className={cn(collapsed && "sr-only")}>{brand.name}</span>
      </p>
    );
  }
  if (collapsed) {
    return (
      <p className="flex min-h-10 items-center justify-center text-lg font-bold">
        {symbol ? <BrandSymbol src={symbol} /> : <span aria-hidden="true">{initials(brand.shortName)}</span>}
        <span className="sr-only">{brand.name}</span>
      </p>
    );
  }
  return (
    <p className="flex min-w-0 items-center gap-2 text-base font-bold">
      {brand.logo ? (
        <Logo logo={brand.logo} alt={brand.name} className="max-h-12 min-w-0 max-w-full" />
      ) : (
        <>
          {symbol && <BrandSymbol src={symbol} />}
          <span className="min-w-0 [overflow-wrap:anywhere]">{brand.shortName}</span>
        </>
      )}
    </p>
  );
}

/** Über der Überschrift von Anmeldung und Einladung. Ohne eigene Angaben nichts. */
export function BrandHeader({ brand }: { brand: Brand }) {
  if (!hasBrand(brand)) return null;
  const symbol = brand.icons?.["icon-192.png"];
  return (
    <div className="flex flex-col items-start gap-3">
      {brand.logo ? (
        // Der Name steht sichtbar darunter, das Bild braucht keinen eigenen Text.
        <Logo logo={brand.logo} alt="" className="max-h-16 max-w-full" />
      ) : (
        symbol && <BrandSymbol src={symbol} />
      )}
      <p className="text-lg font-bold [overflow-wrap:anywhere]">{brand.name}</p>
    </div>
  );
}
