# 0043: Weitere Push-Anlässe und Lesehäkchen

Status: angenommen (31.12.2026). Ergänzt [0017](0017-pwa-offline-push.md), [0025](0025-meldungen.md), [0028](0028-aushaenge.md), [0029](0029-ruhezeiten-benachrichtigungen.md), [0035](0035-sicherheitsunterweisung.md).

## Kontext

Bisher erfuhr das Büro manches erst beim Öffnen der App (eingereichte Führerscheinfotos, Rückfragen, zurückgehaltene Importe), und die Baustelle merkte eine geänderte Einteilung erst vor Ort. Außerdem war nicht erkennbar, ob eine Meldung oder ein Aushang angekommen ist.

## Entscheidung

**Neue Pushes**, alle ohne Namen, Baustelle und Inhalt:

| Anlass | An | Job | Abschaltbar als |
|---|---|---|---|
| Führerscheinfotos vollständig eingereicht | Admin, Büro (nicht zur eigenen) | `license-check-tick` | `license-submitted` |
| Führerscheinkontrolle überfällig (zusätzlich zur Mail) | zuständige Person | `license-check-tick` | Pflicht |
| Neue Rückfrage, offenes Gespräch | Admin, Büro (nicht zum eigenen) | `training-tick` | `training-instruct` |
| Gespräch bestätigt, Unterschrift fehlt | die Person | `training-tick` | Pflicht |
| Import zurückgehalten | Admin | `winworker-apply` | `imports-held` |
| Einteilung für heute oder morgen geändert | die Person | `winworker-apply` | `site-plan` |
| Meldung in Arbeit | meldende Person | `reports-tick` | `reports-done` |
| Meldung seit 3 Tagen offen (einmal je Meldung) | Admin, Büro | `reports-tick` | `reports-stale` |
| Aushang geändert, nur mit „Alle erneut benachrichtigen“ | alle außer der ändernden Person | `announcements-tick` | `announcements` |

- Es gelten die bisherigen Regeln: erst vermerken, dann senden, höchstens einmal, Ruhezeit beachten. Gemeinsamer Baustein: `modules/notify.ts`.
- Führen mehrere Anlässe auf dieselbe Seite, trägt der Push ein eigenes Kennzeichen (`tag`), sonst ersetzt der spätere auf dem Gerät den früheren.
- Ereignisse, die älter als 24 Stunden sind, lösen nichts aus. Nach einem Update kommt so keine Flut. Ausnahme: „seit 3 Tagen offen“ fasst beim ersten Lauf alle alten Meldungen in einem Push zusammen.
- **Einsatzplan:** Verglichen werden beim Übernehmen die Baustellen je Person für heute und morgen, vorher und nachher. Gespeichert wird dafür nichts. Der erste Stand eines Betriebs meldet nichts.
- **Zurückgehaltener Import:** Kommt derselbe zu kleine Stand mit jedem Sync wieder, bleibt es bei einem Push. Nach Freigeben oder Verwerfen zählt es neu.

**Lesehäkchen**, Grundlage ist der schon vorhandene Zeitpunkt „Eingang zuletzt angesehen“ (`inbox_reads`):

- **Eigene Meldung:** ein Haken „Gesendet“, zwei farbige „Gesehen“, sobald jemand anderes aus dem Büro die Liste danach geöffnet hat oder die Meldung in Arbeit ist. Bei erledigten entfällt das Häkchen.
- **Aushang:** Wer Aushänge schreiben darf, sieht die Anzahl, z. B. 14/20. Nach „Alle erneut benachrichtigen“ zählt sie neu.
- Als angesehen gilt nur die ungefilterte Liste offener Meldungen. Kommt bei offener Seite etwas Neues dazu, zählt das auch.
- **Nur Anzahlen, keine Namen, keine Zeitpunkte.** Fremde `inbox_reads` bleiben per RLS für alle gesperrt, auch für Admins. Die Job-Rolle zählt (`server/read-receipts.ts`), nur das Ergebnis verlässt den Server.

## Folgen

- Migrationen 0061/0062: neue Zeitstempel-Spalten, neue Themen in `push_mutes`, eng begrenzte Rechte für `job_service`. Kein Datenverlust, keine neue Tabelle. Service Worker `VERSION` 9 (`tag`).
- „Gesehen“ heißt: Liste geöffnet, nicht gelesen oder verstanden. Für Pflichtinhalte gibt es Unterweisungen mit Unterschrift.
- In sehr kleinen Betrieben lässt sich aus einer Anzahl auf Personen schließen (1/2). Eine Namensliste wäre eine Auswertung je Person und bräuchte eine eigene Entscheidung.
