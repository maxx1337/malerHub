"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BackLink } from "@/components/back-link";

/**
 * Liste wiederfinden: Beim Zurückkehren aus einem Eintrag stehen Suche, Filter, Sortierung und
 * Scrollposition wie vorher. Die Zurück-Taste des Browsers kann das selbst; dies ist für den
 * Zurück-Link der Detailseite. Gemerkt wird nur im Tab (`sessionStorage`).
 */
interface Memory {
  url: string;
  y: number;
  /** Vom Zurück-Link gesetzt: beim nächsten Anzeigen der Liste dorthin scrollen. */
  restore?: boolean;
}

const keyOf = (path: string) => `list:${path}`;

function read(path: string): Memory | null {
  try {
    return JSON.parse(sessionStorage.getItem(keyOf(path)) ?? "null") as Memory | null;
  } catch {
    return null;
  }
}

function write(path: string, memory: Memory) {
  try {
    sessionStorage.setItem(keyOf(path), JSON.stringify(memory));
  } catch {
    // Speicher gesperrt (privater Modus): dann eben ohne Gedächtnis.
  }
}

export function forgetLists() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(keyOf(""))) sessionStorage.removeItem(key);
    }
  } catch {
    // Speicher gesperrt: dann wurde auch nichts gemerkt.
  }
}

export function RememberList({ path, children }: { path: string; children: React.ReactNode }) {
  const search = useSearchParams().toString();

  useEffect(() => {
    const url = search ? `${path}?${search}` : path;
    const memory = read(path);
    if (memory?.restore && memory.url === url) window.scrollTo({ top: memory.y, behavior: "instant" });
    write(path, { url, y: memory?.url === url ? memory.y : 0 });
  }, [path, search]);

  // Position beim Öffnen eines Eintrags merken (Tippen, Klick und Enter lösen alle `click` aus).
  const remember = () =>
    write(path, { url: `${window.location.pathname}${window.location.search}`, y: window.scrollY });

  return (
    <div onClickCapture={remember} className="contents">
      {children}
    </div>
  );
}

/** Zurück-Link zur Liste, so wie sie verlassen wurde. */
export function RememberedBackLink({ path, children }: { path: string; children: React.ReactNode }) {
  const [url, setUrl] = useState(path);
  useEffect(() => setUrl(read(path)?.url ?? path), [path]);
  return (
    <BackLink
      href={url}
      scroll={url === path}
      onClick={() => {
        const memory = read(path);
        if (memory) write(path, { ...memory, restore: true });
      }}
    >
      {children}
    </BackLink>
  );
}
