"use client";

const PREFIX = "unterweisung:";

/** Zwischenstand eines Lernpakets, je Person und Inhalt, nur in diesem Tab (`sessionStorage`). */
export const progressKey = (ownerId: string, versionId: string) => `${PREFIX}${ownerId}:${versionId}`;

/** Beim Abmelden: Auf einem gemeinsamen Gerät soll niemand den Stand der vorigen Person vorfinden. */
export function forgetProgress() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // Speicher gesperrt: dann wurde auch nichts gemerkt.
  }
}
