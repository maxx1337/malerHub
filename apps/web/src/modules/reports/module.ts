import type { ModuleDefinition } from "../registry";
import { MODULE_ID } from "./domain";

export const reportsModule: ModuleDefinition = {
  id: MODULE_ID,
  name: "Meldungen (Mangel, Schaden, Material)",
  href: "/meldungen",
  permission: null,
};
