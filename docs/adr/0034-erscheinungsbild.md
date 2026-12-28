# 0034 Erscheinungsbild je Betrieb

**Status:** angenommen, umgesetzt (2026-12-23), um die Akzentfarbe erweitert (2026-12-28, #121). Ergänzt [0017](0017-pwa-offline-push.md), [0022](0022-eigene-domains.md).

**Kontext:** Jeder Betrieb soll die App unter eigenem Namen und Symbol nutzen. Das muss auch vor der Anmeldung wirken (Anmeldeseite, Installation auf dem Handy), ohne Betriebsspezifisches im Code.

**Entscheidung:**
- Tabelle `tenant_branding` (eine Zeile je Betrieb, pflegt der Admin). Fehlt ein Wert, gilt der MalerHub-Standard.
- Bilder werden beim Speichern serverseitig als PNG in festen Größen erzeugt und im Dateispeicher abgelegt. Jede Änderung bekommt eine neue Version in der Adresse, deshalb dauerhaft cachebar.
- **Welcher Betrieb gilt:** angemeldete Person, sonst eigene Adresse (ADR 0022), sonst MalerHub. Auf der Einladungsseite zusätzlich der Betrieb des gültigen Tokens.
- **Manifest:** Route `/manifest.webmanifest`. Chrome holt es ohne Cookies, deshalb steht die öffentliche Kennung in der Adresse (`?b=<publicId>`), auf eigener Adresse kommt der Betrieb aus dem Host. `id` (`/`) und `start_url` bleiben, damit bestehende Installationen dieselbe App bleiben.
- **Push:** Der Versand ergänzt das Symbol (Jobs lesen dafür nur Kennung und Version); `sw.js` nimmt sonst den Standard.
- **Akzentfarbe (2026-12-28):** Der Admin kann eine Farbe festlegen (`accent_color`, nur `#rrggbb`, in App und Datenbank geprüft). Ohne Wert gilt Oxidrot. Die App leitet je Darstellung einen Akzent mit mindestens 4,5:1 ab (`lib/brand-accent.ts`) und ersetzt damit im Seitenkopf nur die vier Akzent-Tokens. Statusfarben bleiben für alle Betriebe gleich. Die frühere Festlegung auf eine globale Akzentfarbe entfällt.
- **Bleibt MalerHub:** Passkey-`rpName`, E-Mail-Absender und -Texte, Betreiber-Oberfläche.

**Folgen:**
- Name, Symbol, Logo und Akzentfarbe eines Betriebs sind für jeden abrufbar, der die zufällige Kennung oder die eigene Adresse kennt ([security.md](../security.md)).
- Auf der gemeinsamen Adresse zeigt die Anmeldeseite MalerHub.
- Installierte Apps übernehmen Änderungen verzögert (Android) oder erst nach erneutem Hinzufügen (iPhone).
- Die gespeicherte Offline-Erfassungsseite enthält Name, Symbol-Adressen und Akzentfarbe aus dem Seitenkopf (keine Personendaten, [ADR 0026](0026-offline-erfassung.md)).
- Die feste Seite „Keine Verbindung“ (`offline.html`) kennt den Betrieb nicht und zeigt immer Oxidrot.
- Ohne eigenes Symbol bleibt das App-Symbol das MalerHub-Zeichen; Initialen gibt es nur in der Seitenleiste.
