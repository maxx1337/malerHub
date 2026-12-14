import type { ModuleDefinition } from "../registry";
import { MODULE_ID } from "./domain";

export const licenseCheckModule: ModuleDefinition = {
  id: MODULE_ID,
  name: "Führerscheinkontrolle",
  href: "/fuehrerschein",
  permission: null,
};
