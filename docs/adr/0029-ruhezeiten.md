# 0029 Ruhezeiten für Benachrichtigungen

**Status:** angenommen, umgesetzt (2026-12-17). Ergänzt [0017](0017-pwa-offline-push.md), [0019](0019-hintergrund-jobs.md).

**Kontext:** Pushes kommen bisher zu jeder Uhrzeit, auch abends und am Wochenende (z. B. neue Aushänge, Erinnerungen zur Führerscheinkontrolle). Für Mitarbeitende im Handwerk ist das störend, und Erreichbarkeit nach Feierabend soll nicht erwartet werden. Abschalten einzelner Themen (`push_mutes`) reicht nicht: Pflicht-Hinweise lassen sich nicht abschalten, und wer ein Thema behalten will, will es trotzdem nicht nachts.

**Entscheidung:**
- **Ruhezeit je Person**, Standard **20:00 bis 06:00 Uhr und am Wochenende ganztags** (deutsche Zeit), auch ohne eigene Einstellung. Unter „Mein Konto“ änderbar (Von, Bis, Wochenende) oder abschaltbar; gilt für alle Geräte der Person.
- **Zurückhalten statt verwerfen:** Fällt ein Push in die Ruhezeit, sendet der Job ihn nicht und vermerkt nur „seit wann etwas wartet“ (`push_quiet_hours.held_at`, erster Zeitpunkt bleibt). Die Push-Jobs an Personen nutzen dafür `holdQuiet` (`modules/quiet-hours.ts`): Meldungen, Aushänge und die Führerscheinkontrolle (Pflicht-Hinweise warten die Ruhezeit ab). Selbst gesetzte Erinnerungen (`reminders-tick`) werden nicht gesammelt, sondern bis zum Ende der Ruhezeit verschoben (`quietNow`).
- **Ein Sammel-Hinweis danach:** Job `quiet-hours-release` (alle 15 min, alle aktiven Betriebe) gibt Personen frei, deren Ruhezeit vorbei ist (bedingtes Zurücksetzen von `held_at`, kein doppelter Versand), und schickt **einen** Push „Während Ihrer Ruhezeit ist etwas Neues gekommen.“ ohne Inhalt, mit dem aktuellen Zähler am App-Symbol. Was genau neu ist, zeigt „Heute“.
- **Rechte (RLS):** Jede Person liest und ändert nur die eigene Einstellung (nie `held_at`), auch Admin sieht fremde nicht. Der Job-Dienst liest im Betrieb und setzt nur `held_at`; Zeilen anlegen darf er nur für Personen des Betriebs. Kein Löschen durch die App; Zeilen gehen mit der Person.

**Folgen:**
- Neue Tabelle `push_quiet_hours`, Migrationen 0039/0040; neue Queue `quiet-hours-release` (eigener Push-Monitor, `JOB_PING_URLS` optional).
- Push-Tests schalten Ruhezeiten für die Seed-Personen ab (`disableQuietHours`), damit sie nicht von der Uhrzeit des Testlaufs abhängen; Ruhezeiten haben eigene Tests mit fester Zeit.
- Die Ruhezeit ist eine Einstellung der Person, keine Arbeitszeit: Sie wird nicht ausgewertet und ist für niemanden sonst sichtbar.
- Offen: Standard je Betrieb einstellbar (z. B. Schichtbetrieb), Feiertage.
