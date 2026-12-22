import type { ModuleDefinition } from "../registry";
import { MODULE_ID } from "./domain";

export const reportsModule: ModuleDefinition = {
  id: MODULE_ID,
  name: "Meldungen (Mangel, Schaden, Material)",
  short: "Meldungen",
  href: "/meldungen",
  permission: null,
  tab: true,
  // Büro und Geschäftsführung landen direkt bei den eingegangenen Meldungen.
  entryFor: { permission: "reports.view", href: "/meldungen/alle" },
};
