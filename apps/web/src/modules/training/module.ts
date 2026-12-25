import type { ModuleDefinition } from "../registry";
import { MODULE_ID } from "./domain";

export const trainingModule: ModuleDefinition = {
  id: MODULE_ID,
  name: "Unterweisungen",
  href: "/unterweisungen",
  permission: null,
  entryFor: { permission: "training.view", href: "/unterweisungen/uebersicht" },
};
