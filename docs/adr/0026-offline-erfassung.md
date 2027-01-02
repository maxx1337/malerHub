# 0026 Offline-Erfassung von Meldungen

**Status:** angenommen (2026-12-16). Weicht in einem Punkt von [0017](0017-pwa-offline-push.md) ab (eine Seite im Cache), ergänzt [0025](0025-meldungen.md).

**Kontext:** Die Baustelle öffnet die App oft ohne Netz neu (Keller, Rohbau, Land). Der Service Worker liefert dann für jede Seite nur `offline.html` ([sw.js](../../apps/web/public/sw.js)), weil ADR 0017 keine Seiten und Daten auf dem Handy speichert. Die Outbox kann Meldungen ohne Netz schon senden, aber nur, wenn `/meldungen` vorher online geladen wurde und die App seitdem offen ist. Wer die App kalt startet, kann nichts erfassen und ruft wieder an oder schreibt per WhatsApp.

**Entscheidung:**
- **Eine Erfassungsseite ohne Serverdaten** `/meldungen/neu` (seit der Nonce-CSP wie alle Seiten pro Anfrage gerendert, der Service Worker speichert Antwort samt CSP-Header, der Nonce der gespeicherten Seite bleibt also gültig): Sie enthält keine Serverdaten und keine Personendaten, braucht auf dem Server keine Anmeldung und liest alles Nötige im Browser aus IndexedDB. Sie nutzt das vorhandene `ReportForm` und sendet wie bisher über die Outbox an `POST /api/meldungen` (Anmeldung, Owner und Idempotenz prüft der Endpunkt, `checkOutboxRequest`).
- **Service Worker:** Die Seite und ihre statischen Dateien werden bei `install` vorab gespeichert und bei jedem erfolgreichen Online-Aufruf ersetzt (nur diese eine Seite, Network-first). Ohne Netz bekommen Navigationen auf `/meldungen*` diese Seite statt `offline.html`. `offline.html` bekommt einen großen Link „Meldung erfassen“, weil die installierte App bei `/` startet. Alle anderen Seiten, API-Antworten und Fotos bleiben außerhalb des Caches. Die Dateien der Erfassungsseite werden beim Kürzen des Caches nicht entfernt. `VERSION` wird erhöht.
- **Auf dem Handy gespeichert (IndexedDB, eigene Tabelle neben der Outbox):**
  - `ownerId` (ID der angemeldeten Person) und ihr **Vorname**. Die Seite zeigt „Wird gesendet als <Vorname>“, damit nach einem Personenwechsel auf dem Handy (z. B. weitergegebenes Firmenhandy) auffällt, unter wem gemeldet wird.
  - aktive Baustellen, die die Person sehen darf (wie `siteOptions`, RLS), für alle Rollen, die Meldungen erfassen (Büro und Admin also die volle Liste, bis etwa 500): **ID, Nummer und Name, der Name vollständig**, auch wenn er einen Kundennamen enthält (z. B. „Wohnhaus Meier“). Die Baustelle sieht diesen Namen in der App ohnehin. Keine Adressen, keine Kundendatensätze. Die ID ist eine technische UUID und wird zum Senden gebraucht.
  - Zeitstempel der letzten Aktualisierung.
- **Erneuern und Löschen:** Bei jedem Online-Aufruf von `/meldungen` werden alle Werte vollständig ersetzt (nicht ergänzt). Abmelden löscht sie zusammen mit der Outbox (`clearOutbox`-Pfad im Abmelde-Knopf). Ist die Liste älter als **14 Tage**, zeigt die Seite keine Baustellen mehr, nur „Keine Baustelle“, und bittet, die App einmal mit Netz zu öffnen.
- **Ohne lokale Daten** (auf diesem Handy noch nie online in `/meldungen`, abgemeldet oder Modul nie geöffnet) zeigt die Seite nur einen Hinweis „Bitte einmal mit Netz anmelden“ und kein Formular.
- **Abgelaufene Sitzung:** Erfassen geht weiter (die Seite prüft keine Sitzung). Beim Senden antwortet der Server mit 401, die Outbox pausiert wie bisher; die App zeigt „Bitte anmelden, damit wartende Meldungen gesendet werden“. Gesendet wird erst, wenn **dieselbe Person** sich wieder anmeldet. Meldet sich eine andere Person an, antwortet der Server mit 409; diese Einträge werden übersprungen und nicht mitgezählt, bis die ursprüngliche Person zurück ist. Beim nächsten Online-Aufruf von `/meldungen` gehören `ownerId` und Baustellenliste dann der neuen Person.
- **Senden nur bei offener App**, auf Android und iPhone (iOS 26) gleich: kein Background Sync (gibt es auf dem iPhone nicht, ADR 0017). Die Outbox sendet beim Start, bei `online`, beim Zurückkehren in die App und alle 30 s, solange etwas wartet. Die Seite sagt nach dem Abschicken ohne Netz klar: „Wird gesendet, sobald Netz da ist und die App offen ist.“

**Begründung (Datensparsamkeit):** Gespeichert wird nur, was das Formular ohne Netz braucht. Baustellennummer und -name sieht die Baustelle in der App ohnehin; Adressen und Kundendatensätze (oft Privatpersonen, ADR 0024) bleiben auf dem Server. Von der Person nur der Vorname (gegen Meldungen unter falschem Namen nach einem Personenwechsel auf dem Handy), keine Rolle, keine früheren Meldungen, keine Fotos außer den wartenden in der Outbox. Die Daten werden bei jedem Online-Besuch überschrieben und beim Abmelden gelöscht, damit auf dem Handy nichts Veraltetes oder Fremdes (z. B. nach Weitergabe eines Firmenhandys) liegen bleibt.

**Alternativen:**
- *Nichts ändern, nur offline.html mit Text „Bitte später melden“:* Die Baustelle weicht auf Anruf und WhatsApp aus, Fotos landen wieder in privaten Chats. Verworfen.
- *Ganze Seite `/meldungen` mit Serverdaten cachen (z. B. Workbox/Serwist, Stale-while-revalidate):* „Meine Meldungen“ mit Texten und signierten Foto-Links lägen im Cache, auch nach dem Abmelden. Widerspricht ADR 0017. Verworfen.
- *Freitext statt Baustellenauswahl ohne Netz:* Speichert nichts, aber Tippfehler und Namen von Kunden im Text; das Büro muss zuordnen. Bleibt Rückfall, wenn die Liste fehlt oder zu alt ist.
- *Background Sync / Periodic Sync:* nur Chromium, nicht iPhone. Verworfen (wie ADR 0017).
- *Native App:* anderer Stack, eigener Release-Zyklus. Verworfen.
- *Lokale Daten mit dem Passkey verschlüsseln (WebAuthn-Erweiterung PRF):* Senkt das Risiko bei Verlust oder fremder Nutzung des Handys (Art. 32 DSGVO), macht die Daten aber nicht „nicht personenbezogen“. Nachteile: Bei jedem Öffnen ohne Netz Fingerabdruck/Gesicht, PRF-Unterstützung auf Android und iOS 26 erst im Gerätetest zu prüfen, Personen mit Microsoft-Anmeldung (ADR 0015) haben keinen Passkey, die Fotos in der Outbox blieben unverschlüsselt. Für Vorname und Baustellenliste vorerst verworfen; Grundschutz sind Geräteverschlüsselung und Bildschirmsperre (Betriebsregel), 14 Tage Höchstalter und Löschen beim Abmelden. Kann später als Ergänzung kommen.

**Folgen:**
- ADR 0017 gilt weiter mit einer Ausnahme: genau eine Seite ohne Daten (`/meldungen/neu`) liegt im Cache. Weitere Offline-Seiten brauchen ein eigenes ADR.
- Neue lokale Daten auf dem Handy: in [privacy.md](../privacy.md) beschreiben, Löschung beim Abmelden testen (Unit-Test).
- Die Seite kann nicht prüfen, ob das Modul noch eingeschaltet ist. Ist es aus, lehnt der Server ab und das Formular zeigt „nicht gesendet“ (wie in ADR 0025).
- Eine Baustelle kann inzwischen abgeschlossen sein. Der Server speichert die Meldung dann ohne Baustelle (ADR 0025).
- Auf einem Handy mit abgelaufener Sitzung, das inzwischen jemand anderes nutzt (z. B. weitergegebenes Firmenhandy), kann jemand anderes eine Meldung erfassen, die später unter der zuletzt angemeldeten Person gesendet wird. Die Seite zeigt deshalb den Vornamen, unter dem gesendet wird.
- Sitzungen der Baustelle laufen weiter 30 Tage; bei abgelaufener Sitzung genügt der Hinweis, sich anzumelden. Das Büro verlängert keine Sitzungen.
- E2E-Test offline (Kaltstart → erfassen → online → genau eine Meldung) wird Pflicht für Änderungen an `sw.js` und der Erfassungsseite.
- Gerätetests auf Android und iOS 26 (Aufgabe A5 in [aufgaben.md](../aufgaben.md)) prüfen den Kaltstart ohne Netz.

**Ergänzung 2026-12-17 (Geräte):** Handys werden nicht reihum geteilt. Wer ein Firmenhandy hat, nutzt es allein; die anderen nutzen ihr privates Handy. Die Schutzmaßnahmen für Personenwechsel bleiben, weil Firmenhandys bei Wechsel oder Ausscheiden weitergegeben werden. Auf privaten Handys kann der Betrieb nichts aus der Ferne löschen; das stützt die Datensparsamkeit dieses ADR zusätzlich.

**Entschiedene Fragen (2026-12-16):**
- Höchstalter der lokalen Baustellenliste: 14 Tage.
- Vorname der Person ohne Netz anzeigen: ja.
- Volle Baustellenliste auch für Büro und Admin: ja.
- Hinweis bei abgelaufener Sitzung reicht: ja.
- Baustellennamen vollständig speichern, auch wenn sie Kundennamen enthalten: ja.
- Verschlüsselung mit dem Passkey: vorerst nicht (siehe Alternativen).

**Ergänzung 2027-01-02 (eingeplante Baustellen oben, #30):** Die Auswahl zeigt zuerst die eigenen eingeplanten Baustellen (heute, dann die nächsten sechs Tage), danach die übrigen nach Nummer. Damit das auch ohne Netz geht, liegt je eingeplanter Baustelle zusätzlich `plan` auf dem Handy (`today` oder `next` und der Tag, für den der Server das ermittelt hat), **keine Termine** und nichts über andere Personen. Ist dieser Stand nicht von heute (auch wenn die Seite über Nacht offen war), heißt die Gruppe „Zuletzt eingeplant“, weil „heute“ dann nicht mehr stimmt. Höchstalter und Löschen wie bei der Baustellenliste. Vorausgewählt wird nichts. Ohne Standortabfrage: GPS bleibt gesperrt und ist nicht entschieden.
