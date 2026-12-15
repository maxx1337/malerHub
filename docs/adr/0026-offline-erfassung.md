# 0026 Offline-Erfassung von Meldungen

**Status:** vorgeschlagen (2026-12-15), Freigabe durch den Menschen offen. Weicht in einem Punkt von [0017](0017-pwa-offline-push.md) ab (eine Seite im Cache), ergänzt [0025](0025-meldungen.md). Umsetzung: Aufgabe A2 in [aufgaben.md](../aufgaben.md).

**Kontext:** Die Baustelle öffnet die App oft ohne Netz neu (Keller, Rohbau, Land). Der Service Worker liefert dann für jede Seite nur `offline.html` ([sw.js](../../apps/web/public/sw.js)), weil ADR 0017 keine Seiten und Daten auf dem Handy speichert. Die Outbox kann Meldungen ohne Netz schon senden, aber nur, wenn `/meldungen` vorher online geladen wurde und die App seitdem offen ist. Wer die App kalt startet, kann nichts erfassen und ruft wieder an oder schreibt per WhatsApp.

**Entscheidung:**
- **Eine statische Erfassungsseite** `/meldungen/neu`: Sie enthält keine Serverdaten und keine Personendaten, braucht auf dem Server keine Anmeldung und liest alles Nötige im Browser aus IndexedDB. Sie nutzt das vorhandene `ReportForm` und sendet wie bisher über die Outbox an `POST /api/meldungen` (Anmeldung, Owner und Idempotenz prüft der Endpunkt, `checkOutboxRequest`).
- **Service Worker:** Die Seite und ihre statischen Dateien werden bei `install` vorab gespeichert und bei jedem erfolgreichen Online-Aufruf ersetzt (nur diese eine Seite, Network-first). Ohne Netz bekommen Navigationen auf `/meldungen*` diese Seite statt `offline.html`. `offline.html` bekommt einen großen Link „Meldung erfassen“, weil die installierte App bei `/` startet. Alle anderen Seiten, API-Antworten und Fotos bleiben außerhalb des Caches. Die Dateien der Erfassungsseite werden beim Kürzen des Caches nicht entfernt. `VERSION` wird erhöht.
- **Auf dem Handy gespeichert (IndexedDB, eigene Tabelle neben der Outbox):**
  - `ownerId` (ID der angemeldeten Person, kein Name),
  - aktive Baustellen, die die Person sehen darf (wie `siteOptions`, RLS): **nur ID, Nummer und Name**. Keine Adressen, keine Kundennamen. Die ID ist eine technische UUID und wird zum Senden gebraucht.
  - Zeitstempel der letzten Aktualisierung.
- **Erneuern und Löschen:** Bei jedem Online-Aufruf von `/meldungen` werden alle drei Werte vollständig ersetzt (nicht ergänzt). Abmelden löscht sie zusammen mit der Outbox (`clearOutbox`-Pfad im Abmelde-Knopf). Ist die Liste älter als die zulässige Höchstdauer (offene Frage, Vorschlag 14 Tage), zeigt die Seite keine Baustellen mehr, nur „Keine Baustelle“, und bittet, die App einmal mit Netz zu öffnen.
- **Ohne lokale Daten** (auf diesem Handy noch nie online in `/meldungen`, abgemeldet oder Modul nie geöffnet) zeigt die Seite nur einen Hinweis „Bitte einmal mit Netz anmelden“ und kein Formular.
- **Abgelaufene Sitzung:** Erfassen geht weiter (die Seite prüft keine Sitzung). Beim Senden antwortet der Server mit 401, die Outbox pausiert wie bisher; die App zeigt „Bitte anmelden, damit wartende Meldungen gesendet werden“. Gesendet wird erst, wenn **dieselbe Person** sich wieder anmeldet. Meldet sich eine andere Person an, antwortet der Server mit 409; diese Einträge werden übersprungen und nicht mitgezählt, bis die ursprüngliche Person zurück ist (Aufgabe A4). Beim nächsten Online-Aufruf von `/meldungen` gehören `ownerId` und Baustellenliste dann der neuen Person.
- **Senden nur bei offener App**, auf Android und iPhone (iOS 26) gleich: kein Background Sync (gibt es auf dem iPhone nicht, ADR 0017). Die Outbox sendet beim Start, bei `online`, beim Zurückkehren in die App und alle 30 s, solange etwas wartet. Die Seite sagt nach dem Abschicken ohne Netz klar: „Wird gesendet, sobald Netz da ist und die App offen ist.“

**Begründung (Datensparsamkeit):** Gespeichert wird nur, was das Formular ohne Netz braucht. Baustellennummer und -name sieht die Baustelle in der App ohnehin; Adressen und Kundennamen (oft Privatpersonen, ADR 0024) bleiben auf dem Server. Kein Name der Person, keine Rolle, keine früheren Meldungen, keine Fotos außer den wartenden in der Outbox. Die Daten werden bei jedem Online-Besuch überschrieben und beim Abmelden gelöscht, damit auf geteilten Handys nichts Veraltetes oder Fremdes liegen bleibt.

**Alternativen:**
- *Nichts ändern, nur offline.html mit Text „Bitte später melden“:* Die Baustelle weicht auf Anruf und WhatsApp aus, Fotos landen wieder in privaten Chats. Verworfen.
- *Ganze Seite `/meldungen` mit Serverdaten cachen (z. B. Workbox/Serwist, Stale-while-revalidate):* „Meine Meldungen“ mit Texten und signierten Foto-Links lägen im Cache, auch nach dem Abmelden. Widerspricht ADR 0017. Verworfen.
- *Freitext statt Baustellenauswahl ohne Netz:* Speichert nichts, aber Tippfehler und Namen von Kunden im Text; das Büro muss zuordnen. Bleibt Rückfall, wenn die Liste fehlt oder zu alt ist.
- *Background Sync / Periodic Sync:* nur Chromium, nicht iPhone. Verworfen (wie ADR 0017).
- *Native App:* anderer Stack, eigener Release-Zyklus. Verworfen.

**Folgen:**
- ADR 0017 gilt weiter mit einer Ausnahme: genau eine Seite ohne Daten (`/meldungen/neu`) liegt im Cache. Weitere Offline-Seiten brauchen ein eigenes ADR.
- Neue lokale Daten auf dem Handy: in [privacy.md](../privacy.md) beschreiben, Löschung beim Abmelden testen (Unit-Test).
- Die Seite kann nicht prüfen, ob das Modul noch eingeschaltet ist. Ist es aus, lehnt der Server ab und das Formular zeigt „nicht gesendet“ (wie in ADR 0025).
- Eine Baustelle kann inzwischen abgeschlossen sein. Der Server speichert die Meldung dann ohne Baustelle (ADR 0025).
- Auf einem geteilten Handy mit abgelaufener Sitzung kann jemand anderes eine Meldung erfassen, die später unter der zuletzt angemeldeten Person gesendet wird. Die Seite weist darauf hin; siehe offene Fragen.
- E2E-Test offline (Kaltstart → erfassen → online → genau eine Meldung) wird Pflicht für Änderungen an `sw.js` und der Erfassungsseite.
- Gerätetests auf Android und iOS 26 (Aufgabe A5) prüfen den Kaltstart ohne Netz.

**Offene Fragen (an den Menschen):**
- Wie alt darf die lokale Baustellenliste höchstens sein, bevor sie nicht mehr angezeigt wird? Vorschlag 14 Tage (Sitzungen laufen 30 Tage).
- Soll die Seite ohne Netz zeigen, unter wem gesendet wird (z. B. Vorname)? Das wäre ein Name auf dem Handy; ohne ihn bleibt das Risiko, dass auf geteilten Handys unter der falschen Person gemeldet wird.
- Soll das Büro (das alle Baustellen sieht, bis zu 500) auch die volle Liste lokal bekommen, oder nur die Baustelle (`worker`)?
- Reicht der Hinweis auf eine abgelaufene Sitzung, oder soll das Büro Sitzungen der Baustelle verlängern können (heute 30 Tage)?
- Enthalten Baustellennamen aus WinWorker im Pilotbetrieb Kundennamen (z. B. „Wohnhaus Meier“)? Dann wäre auch der Name eine Kundenangabe auf dem Handy; ggf. nur die Nummer speichern.
