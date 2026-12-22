import type { ModuleDefinition } from "../registry";
import { MODULE_ID } from "./domain";

export const announcementsModule: ModuleDefinition = {
  id: MODULE_ID,
  name: "Aushänge (Infos vom Büro)",
  short: "Aushänge",
  href: "/aushaenge",
  permission: null,
  tab: true,
};
