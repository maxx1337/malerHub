import type { Platform } from "@/lib/device";
import { Notice } from "./ui";

/** Hinweis „App auf den Startbildschirm“ – Android und iPhone haben dafür keinen einheitlichen Knopf. */
export function InstallHint({ platform }: { platform: Platform }) {
  if (platform === "ios") {
    return (
      <Notice>
        <strong>Tipp:</strong> In Safari unten auf Teilen tippen → „Zum Home-Bildschirm“. Dann haben Sie
        MalerHub wie eine App auf dem iPhone.
      </Notice>
    );
  }
  if (platform === "android") {
    return (
      <Notice>
        <strong>Tipp:</strong> In Chrome oben rechts auf ⋮ tippen → „Zum Startbildschirm hinzufügen“. Dann
        haben Sie MalerHub wie eine App auf dem Handy.
      </Notice>
    );
  }
  return null;
}
