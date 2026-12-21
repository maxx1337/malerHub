import type { PGlite } from "@electric-sql/pglite";

/**
 * Nachrichten des erweiterten Protokolls (Parse, Bind, Describe, Execute, Close, Flush). Sie gehören
 * bis zum nächsten Sync zusammen: die unbenannte Abfrage und das Portal leben in der einen
 * PGlite-Sitzung, die sich alle Verbindungen teilen.
 */
const EXTENDED = new Set([..."PBDECH"].map((c) => c.charCodeAt(0)));

/**
 * PGlite für `PGLiteSocketServer` vorbereiten.
 *
 * Der Socket-Server reiht jede Protokollnachricht einzeln ein und hält Nachrichten einer Verbindung
 * nur innerhalb einer Transaktion zusammen (`isInTransaction()`). Ohne Transaktion konnte so zwischen
 * Parse und Bind einer Verbindung das Parse einer anderen landen. Hier meldet `isInTransaction()`
 * deshalb auch dann `true`, wenn die zuletzt ausgeführte Nachricht zu einer noch offenen Folge des
 * erweiterten Protokolls gehört. Der Server nimmt dann die nächste Nachricht derselben Verbindung.
 * Bricht eine Verbindung mitten in der Folge ab, sendet der Server ein ROLLBACK (außerhalb einer
 * Transaktion nur eine Warnung) und gibt die Sperre frei.
 */
export function serializeExtendedProtocol(pg: PGlite): PGlite {
  let openSequence = false;
  return new Proxy(pg, {
    get(target, prop) {
      if (prop === "isInTransaction") return () => openSequence || target.isInTransaction();
      if (prop === "exec") {
        return (...args: Parameters<PGlite["exec"]>) => {
          openSequence = false;
          return target.exec(...args);
        };
      }
      if (prop === "execProtocolRawStream") {
        return (...args: Parameters<PGlite["execProtocolRawStream"]>) => {
          openSequence = EXTENDED.has(args[0][0] ?? 0);
          return target.execProtocolRawStream(...args);
        };
      }
      // Methoden an das echte Objekt binden (private Felder von PGlite).
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
