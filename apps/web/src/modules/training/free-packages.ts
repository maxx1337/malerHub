/**
 * Kostenlose SCORM-1.2-Pakete der BG RCI („Basiswissen Arbeitsschutz“). Nur Links: Die Nutzungsbedingungen
 * erlauben den Einsatz im eigenen Betrieb, aber keine Weitergabe an Dritte. MalerHub darf die Pakete also
 * nicht mitliefern oder selbst laden; der Betrieb lädt sie dort herunter und hier hoch (geprüft 2026-12-24).
 */
const file = (ref: number) => `https://lernportal.bgrci.de/goto.php/file/${ref}`;

/** Downloadseite mit den Nutzungsbedingungen. */
export const FREE_PACKAGES_PAGE = "https://lernportal.bgrci.de/goto.php/cat/152480";
export const FREE_PACKAGES_PROVIDER = "BG RCI";

const PACKAGES = {
  verhalten: { title: "Sicheres Verhalten im Betrieb", megabytes: 25, url: file(149919) },
  verantwortung: { title: "Verantwortung der Mitarbeiter", megabytes: 15, url: file(149920) },
  massnahmen: { title: "Arbeitsschutzmaßnahmen im Betrieb", megabytes: 16, url: file(149903) },
  leitern: { title: "Leitern", megabytes: 39, url: file(149918) },
  haut: { title: "Gesunde Haut", megabytes: 28, url: file(149910) },
  psa: { title: "Persönliche Schutzausrüstung", megabytes: 25, url: file(149917) },
  staub: { title: "Staub", megabytes: 49, url: file(149921) },
  laerm: { title: "Lärm", megabytes: 54, url: file(149915) },
  handmaschinen: { title: "Elektrische Handmaschinen", megabytes: 35, url: file(149904) },
  schutzeinrichtung: { title: "Mechanische Schutzeinrichtung", megabytes: 27, url: file(149916) },
  instandhaltung: { title: "Instandhaltung und Störungsbeseitigung", megabytes: 57, url: file(149913) },
  ruecken: { title: "Gesunder Rücken", megabytes: 30, url: file(149911) },
  "erste-hilfe": { title: "Erste Hilfe", megabytes: 36, url: file(149906) },
} as const;

export type FreePackageId = keyof typeof PACKAGES;
export interface FreePackage {
  title: string;
  megabytes: number;
  url: string;
}

export const freePackages = (ids: readonly FreePackageId[]): FreePackage[] => ids.map((id) => PACKAGES[id]);
export const FREE_PACKAGE_IDS = Object.keys(PACKAGES) as FreePackageId[];
