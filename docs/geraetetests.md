# Gerätetests Android und iOS 26

Protokoll zum Abhaken auf echten Handys (Aufgabe A5 in [aufgaben.md](aufgaben.md)). Was Playwright nicht kann (echte Push-Zustellung, Kamera-Erlaubnis, Home-Bildschirm, App beenden), wird hier von Hand geprüft. Automatische Tests: [testing.md](testing.md).

## Was schon automatisch läuft

Diese Abläufe prüft die CI bei jedem Pull Request auf simuliertem Android (Chromium); iPhone (WebKit) läuft nur wöchentlich auf `main` und von Hand. Nachts zusätzlich mit echtem Chrome im Android-Emulator. Die Gerätetests unten ersetzen sie nicht: Simulation ist kein iOS, kein Home-Bildschirm und kein echter Flugmodus.

| Ablauf | Android simuliert | iPhone simuliert | Chrome im Emulator (nachts) | Gerätetest bleibt nötig für |
|---|---|---|---|---|
| Kaltstart ohne Netz, Meldung erfassen, kommt genau einmal an (G9) | ja | ja | ja | Start über das Symbol, echter Flugmodus |
| Meldung ohne Netz wartet, wird online gesendet (Teil von G3) | ja | ja | ja | App wegwischen, Handy-Neustart, Foto |
| Meldung mit Foto (simulierte Kamera) | ja | nein | nein | Kamera-Erlaubnis (G2, G7) |
| Abmelden löscht die Daten für die Erfassung ohne Netz (Teil von G10) | ja | ja | nein | Warnung mit wartendem Foto |
| Abgelaufene Sitzung: nichts senden, nach Anmeldung genau einmal (Teil von G11) | ja | ja | nein | Personenwechsel mit Sperren/Entsperren |
| Offline-Seite und Hinweis ohne Netz | ja | ja | nein | |
| Anmeldung mit Passkey | ja (virtuell) | nein | nein | Face ID / Fingerabdruck (G1, G5) |
| Push | nur das Angebot | nein | nein | Zustellung (G4, G6) |

## Vorbereitung

- **Testumgebung mit HTTPS** und Produktions-Build: Service Worker, Passkeys, Kamera und Push gehen nur über HTTPS (nicht über `http://<IP>:3000`), der Service Worker nur im Produktions-Build. Nie die Produktion eines Betriebs nutzen.
- **Nur Seed-Daten und Testkonten** aus dem [README](../README.md#testkonten-seed-erfundene-daten), z. B. Betrieb `muster-maler`: `aworker1@example.test` (Baustelle), `aworker2@example.test` (zweite Person für den Personenwechsel), `aoffice@example.test` (Büro, bekommt Push bei neuen Meldungen). Einladungslinks mit `pnpm auth:invite` gegen die Testumgebung.
- Modul Meldungen eingeschaltet (`pnpm db:module --tenant muster-maler --enable reports`), VAPID-Schlüssel gesetzt.
- Keine echten Fotos von Kunden, Personen oder Kennzeichen. Fotografieren Sie z. B. eine Wand oder ein Blatt Papier.
- Gefundene Fehler als eigene Aufgabe in [aufgaben.md](aufgaben.md) eintragen und in „Bemerkung“ verlinken.

**Ergebnis:** `ok`, `Fehler` oder `nicht getestet`. Bei jedem Durchlauf eine neue Zeile anlegen, alte Zeilen stehen lassen.

---

## Android (Chrome)

### G1 · Installation als App
**Schritte:**
1. Testumgebung in Chrome öffnen, mit Einladungslink als `aworker1` anmelden (Passkey anlegen).
2. Chrome-Menü → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
3. App über das neue Symbol öffnen.

**Erwartet:** Symbol „MalerHub“ auf dem Startbildschirm, App öffnet ohne Adressleiste, Person ist angemeldet.

| Datum | Gerät | Android / Chrome | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G2 · Kamera-Erlaubnis
**Schritte:**
1. In der App „Meldungen“ → „Foto hinzufügen“.
2. Erlaubnis-Abfrage bestätigen („Bei Nutzung der App zulassen“), Foto aufnehmen.
3. App schließen, wieder öffnen, erneut „Foto hinzufügen“.
4. In den Android-Einstellungen die Kamera für die App sperren, erneut „Foto hinzufügen“.

**Erwartet:** „Foto hinzufügen“ zeigt ein Live-Bild (Galerie ist ein eigener Knopf, G12). Nach Schritt 3 keine neue Abfrage. Nach Schritt 4 eine verständliche Meldung statt eines leeren Bildes.

| Datum | Gerät | Android / Chrome | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G3 · Wartende Meldungen nach App beenden und Neustart
**Schritte:**
1. Als `aworker1` „Meldungen“ öffnen (mit Netz).
2. Flugmodus an. Zwei Meldungen abschicken, eine davon mit Foto.
3. Hinweis „2 Meldungen warten“ prüfen.
4. App über „Zuletzt verwendet“ wegwischen (beenden). Handy neu starten.
5. Flugmodus aus, App öffnen, „Meldungen“ öffnen und etwa 1 Minute offen lassen.
6. Als `aoffice` (anderes Gerät oder Browser) auf der Startseite „Meldungen“ öffnen (führt direkt zur Liste).

**Erwartet:** Nach dem Neustart sind beide Meldungen noch da und werden ohne weiteres Zutun gesendet. Im Büro erscheint jede Meldung **genau einmal**, das Foto ist zu sehen. Auf dem Handy verschwindet der Hinweis.

| Datum | Gerät | Android / Chrome | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G4 · Push
**Schritte:**
1. Als `aoffice` auf dem Android-Handy die Startseite öffnen. Im Dialog „Sollen wir Ihnen Bescheid geben?“ auf „Benachrichtigungen einschalten“ tippen, Erlaubnis geben.
2. „Dieses Handy“ → „Testnachricht senden“.
3. App schließen. Von einem anderen Gerät als `aworker1` eine Meldung abschicken.
4. Auf die Benachrichtigung tippen.

**Erwartet:** Abfrage erst nach dem Tipp, nie von selbst. Testnachricht und „Es gibt eine neue Meldung von der Baustelle.“ kommen auch bei geschlossener App, ohne Namen und ohne Inhalt der Meldung. Der Tipp öffnet die App auf der passenden Seite.

| Datum | Gerät | Android / Chrome | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

---

## iPhone (iOS 26, Safari, Home-Bildschirm)

### G5 · Installation auf dem Home-Bildschirm
**Schritte:**
1. Testumgebung in Safari öffnen, mit Einladungslink als `aoffice` anmelden (Face ID / Touch ID).
2. Teilen → „Zum Home-Bildschirm“.
3. App über das neue Symbol öffnen.

**Erwartet:** App öffnet ohne Safari-Leisten. Ob die Anmeldung aus Safari übernommen wird oder erneut nötig ist, in „Bemerkung“ notieren.

| Datum | Gerät | iOS | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G6 · Push
**Schritte:**
1. Home-Bildschirm-App zum ersten Mal öffnen und anmelden. Im Dialog „Sollen wir Ihnen Bescheid geben?“ auf „Benachrichtigungen einschalten“ tippen, Erlaubnis geben.
2. „Dieses Handy“ → „Testnachricht senden“.
3. App schließen, iPhone sperren. Von einem anderen Gerät als `aworker1` eine Meldung abschicken.
4. Auf die Benachrichtigung tippen.
5. Zum Vergleich: dieselbe Seite in Safari (nicht Home-Bildschirm) öffnen.

**Erwartet:** Wie G4. In Safari fragt die Startseite nicht. In Safari ohne Home-Bildschirm erscheint der Hinweis „Auf dem iPhone gehen Benachrichtigungen nur, wenn MalerHub auf dem Home-Bildschirm liegt: …“ statt des Knopfs.

| Datum | Gerät | iOS | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G7 · Kamera-Erlaubnis (wird sie wiederholt abgefragt?)
**Schritte:**
1. In der Home-Bildschirm-App „Meldungen“ → „Foto hinzufügen“, Erlaubnis geben, Foto aufnehmen.
2. Sofort noch ein Foto (neue Meldung).
3. App schließen (wegwischen), wieder öffnen, Foto aufnehmen.
4. Nach einem Tag erneut.

**Erwartet:** Live-Bild. Notieren, bei welchem Schritt iOS erneut fragt. Wiederholte Abfragen sind kein Fehler der App, aber für die Baustelle wichtig (ggf. Hinweis in der App nötig).

| Datum | Gerät | iOS | Ergebnis | Bemerkung (wann erneut gefragt?) |
|---|---|---|---|---|
| | | | | |

### G8 · Outbox nach mehreren Tagen ohne Nutzung
**Schritte:**
1. Als `aworker1` in der Home-Bildschirm-App „Meldungen“ öffnen.
2. Flugmodus an, eine Meldung mit Foto abschicken. App schließen.
3. iPhone **mindestens 3 Tage** nicht für MalerHub nutzen (Flugmodus nach Schritt 2 wieder aus).
4. App öffnen, „Meldungen“ öffnen.

**Erwartet:** Die Meldung ist noch da und wird beim Öffnen gesendet (genau einmal im Büro). Hat iOS die Daten gelöscht, Anzahl der Tage und Speicherstand in „Bemerkung“ notieren.

| Datum Start | Datum Ende | Gerät | iOS | Ergebnis | Bemerkung |
|---|---|---|---|---|---|
| | | | | | |

### G9 · Kaltstart ohne Netz
**Schritte:**
1. Als `aworker1` mit Netz einmal „Meldungen“ öffnen. App schließen (wegwischen).
2. Flugmodus an, App über das Symbol öffnen.
3. Meldung erfassen, Baustelle wählen, abschicken.
4. Flugmodus aus, App offen lassen.

**Erwartet:** Ohne Netz erscheint die Erfassungsseite mit Baustellen (nur Nummer und Name). Nach Netz kommt die Meldung genau einmal im Büro an. Gleicher Test auch auf Android sinnvoll.

| Datum | Gerät | iOS | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

---

## Beide Geräte

### G10 · Abmelden leert die Outbox
**Schritte:**
1. Als `aworker1` Flugmodus an, eine Meldung mit Foto abschicken.
2. „Mehr“ → „Abmelden“.
3. Warnung lesen, dann „Angemeldet bleiben“.
4. Erneut „Abmelden“ → „Trotzdem abmelden“.
5. Flugmodus aus, wieder als `aworker1` anmelden, etwa 1 Minute warten.

**Erwartet:** Warnung „Auf diesem Handy ist noch 1 Foto oder Meldung nicht hochgeladen, …“. Nach „Trotzdem abmelden“ kommt die Meldung nie im Büro an und es wartet nichts mehr auf dem Handy. War Push eingeschaltet, ist es nach der neuen Anmeldung unter „Dieses Handy“ aus.

| Datum | Gerät | OS / Browser | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G11 · Personenwechsel auf einem Gerät (abgelaufene Sitzung)
**Schritte:**
Nicht „Abmelden“ benutzen: das löscht die Outbox. Eine abgelaufene Sitzung wird so nachgestellt: `aadmin` sperrt die Person unter „Team“ (meldet überall ab) und entsperrt sie gleich wieder.

1. Als `aworker1` Flugmodus an, eine Meldung abschicken.
2. `aadmin` sperrt und entsperrt `aworker1` (anderes Gerät).
3. Flugmodus aus, auf dem Handy als `aworker2` anmelden (Einladungslink), „Meldungen“ öffnen, 1 Minute warten.
4. `aadmin` sperrt und entsperrt `aworker2`.
5. Auf dem Handy wieder als `aworker1` anmelden, 1 Minute warten.

**Erwartet:** Unter `aworker2` wird die Meldung von `aworker1` weder gesendet noch angezeigt oder gezählt. Nach der Anmeldung von `aworker1` kommt sie genau einmal im Büro an, mit `aworker1` als meldender Person.

| Datum | Gerät | OS / Browser | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G12 · Fotos für Meldungen: Galerie, Kamera-App, Vorschaubild, Lesbarkeit
Android und iPhone je einmal.

**Schritte:**
1. Als `aworker1` eine Meldung mit Foto aus der **Galerie** („Aus Galerie oder Kamera-App wählen“) abschicken. Dann eine mit einem Foto der **Kamera-App**. Auf dem iPhone ein Foto im Format HEIC (Standard) wählen; auf Android ein Foto aus der Galerie, das HEIC ist, falls vorhanden.
2. Eines der Bilder mit eingeschaltetem Standort aufgenommen (Wand oder Blatt Papier).
3. Als `aoffice`: Liste „Meldungen“ zeigt das Vorschaubild; Tipp darauf öffnet das Original, „Vergrößern“ zeigt kleine Schrift (Typenschild, Aufkleber) lesbar.
4. Führerschein (Live-Aufnahme, 4K angefordert): Vorderseite fotografieren; Schrift auf dem Führerschein ist im Original lesbar.

**Erwartet:** Foto kommt an, ist richtig gedreht, kein Aufnahmeort im Bild (Foto laden und Eigenschaften prüfen), HEIC wird verständlich behandelt (iPhone: geht; Android: klare Meldung statt Absturz). Kleine Schrift ist im Original lesbar.

| Datum | Gerät | OS / Browser | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

### G13 · Bild am Aushang (Büro)

1. „Aushänge“ → „Neuer Aushang“, Überschrift und Text eingeben, „Bild hinzufügen“, mit der Kamera aufnehmen, beschreiben, veröffentlichen.
2. Zweiter Aushang mit einem Hochformat-Bild aus der Galerie, dabei Flugmodus an. Danach Flugmodus aus.
3. Auf einem anderen Handy „Aushänge“ öffnen, Bild antippen, vergrößern, schließen.

**Erwartet:** Bilder stehen richtig herum. Der zweite Aushang wartet sichtbar und erscheint genau einmal. Das Bild lässt sich vergrößern und schließen.

| Datum | Gerät | OS / Browser | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |

---

## Zusammenfassung

| Datum | Wer | Geräte | Offene Fehler (Aufgaben) |
|---|---|---|---|
| | | | |

### G14 · Unterweisung: Lernpaket und Unterschrift
Android und iPhone je einmal. Modul einschalten (`pnpm db:module --tenant muster-maler --enable training`). Paket mit Ton oder Video verwenden, für das Nutzungsrechte bestehen; nie ins Repo legen.

**Schritte:**
1. Als `aoffice` Thema mit Lernpaket anlegen, in der Vorschau bis zum Ende durchspielen, veröffentlichen, `aworker1` zuweisen.
2. Als `aworker1` „Unterweisungen“ öffnen, Lernpaket im Hochformat und im Querformat bis zum Ende durchspielen.
3. Als `aoffice` das Gespräch bestätigen.
4. Als `aworker1` mit dem Finger unterschreiben, einmal „Noch einmal zeichnen“, dann „Unterschreiben“. PDF-Nachweis öffnen.

**Erwartet:** Paket ist bedienbar, Ton und Video laufen, nach dem Ende erscheint „Geschafft“ bzw. der nächste Schritt. Beim Unterschreiben scrollt die Seite nicht mit. Das PDF zeigt die Unterschrift vollständig.

| Datum | Gerät | OS / Browser | Ergebnis | Bemerkung |
|---|---|---|---|---|
| | | | | |
