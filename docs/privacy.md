# Datenschutz (DSGVO)

Verbindliche Regeln. Bei Zweifel: nachfragen, nicht bauen.

## Grundsätze

- **Hosting in Deutschland** (Hoster austauschbar). Keine Fremddienste mit Personendaten ohne AV-Vertrag und EU-Verarbeitung.
- **Datensparsamkeit:** nur speichern, was für den Zweck nötig ist. Neue personenbezogene Felder nur nach Rückfrage.
- **Löschfristen** pro Datenart festlegen und technisch umsetzen (Job). Beispiel Führerscheinkontrolle: Fotos nach Bestätigung sofort löschen; nur Prüfdatum, Prüfer, Klassen, Ablaufdatum, Ergebnis bleiben.
- **Rollen- und Rechtekonzept** von Anfang an (RLS + App-Autorisierung). Admins können einzelnen Rollen oder Personen zusätzliche Rechte freischalten (z. B. Führerscheine prüfen), nie Protokoll oder Personenverwaltung ([ADR 0031](adr/0031-konfigurierbare-rechte.md)). Freischaltungen speichern nur Recht, Person/Rolle, wer und wann; jede Änderung steht im Protokoll (nur IDs). „Meine Daten herunterladen“ enthält die eigenen Zuständigkeiten.
- **Audit-Log** für Ansehen/Ändern sensibler Daten; `details` nur IDs/Feldnamen, keine Inhalte.

## Keine Leistungs- oder Verhaltenskontrolle

- Keine Auswertungen wie „wer meldet wie oft“, keine Ranglisten, keine Aktivitätsstatistiken pro Person.
- **Einzige Ausnahme:** Pflichtunterweisungen brauchen einen Nachweis je Person ([ADR 0035](adr/0035-sicherheitsunterweisung.md), unten). Gespeichert wird nur, dass bestanden wurde, nie Punkte, Antworten, Versuche oder Dauer.
- Keine Bewegungsprofile. Standort nur, wo zwingend nötig, nur letzter bekannter Ort als Lager/Baustelle, kurze Aufbewahrung, Zugriffe protokolliert. `Permissions-Policy` sperrt Geolocation standardmäßig.

## Anmeldung

- Keine Handynummern: Das Büro teilt Einladungslinks selbst (QR-Code oder WhatsApp). Die WhatsApp-Nachricht enthält nur den Link, keinen Namen.
- Sitzungen speichern weder IP-Adresse noch Browserkennung. Login-Zeitpunkte sind für die App nicht lesbar (keine Auswertung, wer wann angemeldet war).
- Passkeys: nur öffentlicher Schlüssel, Gerätetyp und optionaler Name; die Biometrie bleibt auf dem Handy.
- Einladungen: nur Hash des Tokens; abgelaufene offene werden beim nächsten Link im Betrieb gelöscht, benutzte bleiben als Nachweis (wer wurde wann eingerichtet). Ein täglicher Job (03:15) löscht abgelaufene offene Einladungen und abgelaufene Sitzungen (in allen Betrieben, auch gesperrten).
- E-Mail ist freiwillig (nur für die Microsoft-Anmeldung: Erstverknüpfung). Von Microsoft gespeichert wird nur die Objekt-ID (`oid`) des Kontos, kein Profil, kein Foto, keine Tokens.

## Handy (PWA)

- Service Worker speichert nur App-Dateien (Code, Icons), die Offline-Seite und die Erfassungsseite für Meldungen (ohne Daten, siehe unten) – keine Seiten mit Daten.
- Fotos ohne Netz liegen nur bis zum erfolgreichen Upload in IndexedDB auf dem Handy und werden danach sofort gelöscht. Abmelden löscht sie (mit Warnung). Fehlgeschlagene Uploads löscht die Person selbst unter „Dieses Handy“.
- Kamera: Führerscheinfotos nur als Live-Aufnahme, keine Galerie. Andere Fotos (Meldungen, Aushänge) dürfen auch aus Galerie oder Kamera-App kommen (höchstens 4096 px). Alle Fotos werden auf dem Handy neu erzeugt, ohne EXIF-Daten (kein Aufnahmeort, kein Gerätemodell).
- Push: Erlaubnis nur nach Tipp. „Später“ und „Ausblenden“ beim Angebot auf der Startseite merkt sich nur das Gerät (`localStorage`, mit der ID der Person), nicht der Server. Gespeichert werden nur Endpunkt und Schlüssel (keine Gerätekennung, kein Browser). Löschen beim Ausschalten, Abmelden, wenn der Push-Dienst das Abo ablehnt, und mit der Person. **Benachrichtigungstexte ohne Namen oder andere Personendaten** (laufen über Google/Apple/Mozilla/Microsoft, verschlüsselt). Abos gesperrter Personen löscht der tägliche Job.
- Zähler am App-Symbol: gespeichert wird je Person und Eingang nur **ein** Zeitpunkt „zuletzt angesehen“ (`inbox_reads`), überschrieben bei jedem Ansehen, keine Historie. Lesbar nur für die Person selbst (auch Admin sieht ihn nicht) und für den Job-Dienst zum Berechnen der Zahl im Push. Für die Lesehäkchen (ADR 0043) zählt der Job-Dienst daraus: „Gesehen“ an der eigenen Meldung und die Anzahl je Aushang, nie Namen oder Zeitpunkte. Keine Auswertung, wer wann etwas gelesen hat. Gelöscht mit der Person. Der Push trägt nur die Zahl.
- Benachrichtigungen je Thema abschaltbar unter „Mein Konto“ (je nach Rolle z. B. neue und lange offene Meldungen, Stand eigener Meldungen, Aushänge, Einsatzplan, Prüfaufgaben im Büro). Gespeichert wird nur, welches Thema aus ist (`push_mutes`, ohne Historie), lesbar nur für die Person selbst und den Job-Dienst beim Senden; gelöscht mit der Person. Hinweise zur Führerscheinkontrolle und zu Unterweisungen sind Pflicht und nicht abschaltbar. „Einsatzplan geändert“ nennt weder Tag noch Baustelle; der Vergleich läuft beim Import, gespeichert wird dafür nichts.
- **Ruhezeiten** (ADR 0029): Standard 20–6 Uhr und Wochenende, je Person änderbar. Gespeichert werden nur die Einstellung und „seit wann ein Hinweis wartet“ (`held_at`, wird beim Sammel-Hinweis gelöscht), keine Historie. Lesbar nur für die Person und den Job-Dienst; nicht als Arbeitszeit ausgewertet.
- Keine Auswertung, wer Benachrichtigungen erhält oder öffnet.

## Erscheinungsbild des Betriebs

Anzeigename, Symbol, Logo, Akzentfarbe und Kontaktdaten sind Angaben zum Betrieb, keine Personendaten (bei Einzelunternehmen die geschäftlichen Angaben, die der Admin selbst einträgt). Name, Farbe und Bilder sind ohne Anmeldung abrufbar ([security.md](security.md)), Kontaktdaten stehen nur in PDFs.

## Führerscheinkontrolle

- Fotos (Vorder-/Rückseite) nur mit dem Recht `license.review` (Standard `admin`/`office`, freischaltbar, [ADR 0031](adr/0031-konfigurierbare-rechte.md)), nur über signierte URLs (120 s) mit Anmeldung; jedes Ansehen der Prüfseite steht im Audit-Log (nur IDs). Die Geschäftsführung hat diese Rechte nicht, solange sie nicht freigeschaltet werden.
- Die Fotos werden vor dem Speichern verschlüsselt, der Speicheranbieter kann sie nicht lesen ([security.md](security.md), „Fotos“).
- **Nach Bestätigung werden die Fotos sofort gelöscht** (Datei und Verweis; Test beweist es). Bei Ablehnung werden sie ebenfalls gelöscht, der Fahrer fotografiert neu. Hängengebliebene Dateien entfernt der Job.
- Dauerhaft bleiben nur: Prüfdatum, Prüfer, Klassen, Ablaufdatum, Ergebnis (bzw. Ablehnungsgrund bis zur neuen Einreichung).
- Push-/Mail-Texte ohne Namen. Die Eskalations-Mail nennt nur die Anzahl überfälliger Prüfungen und den Link zur Übersicht.
- Keine Auswertung, wer wie schnell reagiert; die Übersicht zeigt nur den aktuellen Status je Fahrer.
- **Aufbewahrung der Prüfergebnisse:** bis zum 31.12. des dritten Jahres nach Ende des Prüfzeitraums, danach löscht der Job sie (`retainUntil`). Die jeweils letzte Kontrolle eingetragener Fahrer bleibt. Begründung: Eine Kontrolle belegt Fahrten höchstens bis zum Ende ihres Zeitraums; Strafverfolgung des Halters nach § 21 Abs. 1 Nr. 2 / Abs. 2 Nr. 3 StVG (Höchststrafe 1 Jahr) verjährt nach 3 Jahren (§ 78 Abs. 3 Nr. 5 StGB), zivilrechtliche Ansprüche regelmäßig nach 3 Jahren ab Jahresende (§§ 195, 199 BGB). Eine gesetzliche Aufbewahrungspflicht gibt es nicht; Speicherbegrenzung nach Art. 5 Abs. 1 lit. e DSGVO. Mit der Bestätigung wird ein früherer Ablehnungsgrund gelöscht.
- Hinweis: Ein Gesetzentwurf des Bundesrats (BT-Drs. 21/1386) sieht vor, dass eine einmalige Vorlage genügt, wenn kein Anlass besteht; Stand Dezember 2026 nicht als verabschiedet bestätigt. Der Prüfzeitraum ist pro Betrieb einstellbar.

## Meldungen

- Gespeichert werden Art, Text, optional Baustelle und ein Foto (Live-Kamera, Kamera-App oder Galerie, immer neu erzeugt ohne EXIF/GPS) mit einem Vorschaubild (480 px, ohne Metadaten, vom Hintergrund-Job erzeugt) sowie die meldende Person. Das Formular bittet, keine Namen von Kunden oder Kollegen einzutragen.
- **Spracheingabe** ([ADR 0042](adr/0042-spracheingabe.md), nur mit `TRANSCRIPTION_API_KEY`): Aufnahme nur nach Tipp, höchstens 2 Minuten. Die App schickt sie über den eigenen Server an das Speech-to-Text-Modell (Standard IONOS AI Model Hub, Deutschland) und erhält Text zurück. Aufnahme und Text werden dafür weder gespeichert noch geloggt; gespeichert wird erst die abgeschickte Meldung. Stimme ist ein Personendatum: Der Anbieter ist Unterauftragsverarbeiter und gehört in AV-Vertrag und Verzeichnis. Vor dem Produktivstart schriftlich bestätigen lassen, dass die Nicht-Speicherung auch Audio umfasst.
- Baustelle sieht nur eigene Meldungen; Admin, Büro, Geschäftsführung und Personen mit freigeschaltetem Recht `reports.view` sehen alle mit Namen der meldenden Person (für Rückfragen). **Keine Auswertung je Person** (keine Zählung, kein Filter nach Person). Wer erledigt hat, steht nur im Audit-Log. Das Ansehen der Liste fremder Meldungen wird protokolliert (nur Anzahl).
- Fotos und Vorschaubilder nur über signierte URLs (120 s) mit Anmeldung; Ansehen fremder Meldungsfotos wird protokolliert (nur ID). Listen laden das Vorschaubild, die Detailansicht das Original.
- Push an Admin/Büro nur mit Anzahl, ohne Inhalt und ohne Namen.
- Beim Erledigen kann das Büro eine freiwillige Antwort (max. 500 Zeichen) an die meldende Person schreiben; sie sieht sie nur in der App, gelöscht wird sie mit der Meldung (oder beim Wieder öffnen). Die meldende Person bekommt einen Push „Das Büro hat Ihre Meldung erledigt.“ ohne Inhalt, ohne Antworttext und ohne Namen.
- **Erinnerungen („Erinnere mich in …“):** Tabelle `reminders` speichert nur Person, Meldung und Zeitpunkt (keine Inhalte). Nur die Person selbst sieht und ändert ihre Erinnerungen (RLS); höchstens 30 Tage in die Zukunft. **Löschfrist:** mit dem Zustellen (Push „Erinnerung“ ohne Meldungstext und ohne Namen, nur Baustellennummer), beim Erledigen der Meldung, beim Entfernen, sowie mit Meldung oder Person (cascade).
- Status „In Arbeit“ ist ein Zustand der Meldung ohne Personenbezug (wer es gesetzt hat, steht nur im Audit-Log).
- **Löschfrist:** erledigte Meldungen 90 Tage nach dem Erledigen samt Foto und Vorschaubild (Job, auch bei gesperrtem Betrieb oder ausgeschaltetem Modul). Wird die meldende Person gelöscht, bleibt die Meldung ohne Personenbezug.

### Offline-Erfassung

Nach [ADR 0026](adr/0026-offline-erfassung.md) :

- Eine Erfassungsseite ohne Daten liegt im Cache des Service Workers, damit die Baustelle auch ohne Netz melden kann.
- Zusätzlich auf dem Handy (IndexedDB `malerhub-offline`): ID und Vorname der angemeldeten Person (Anzeige „Wird gesendet als …“, falls das Handy die Person gewechselt hat), aktive Baustellen, die die Person sehen darf, **nur ID, Nummer und Name** (der Name vollständig, er kann einen Kundennamen enthalten; keine Adressen, keine Kundendatensätze), je eigener eingeplanter Baustelle nur „heute“ oder „nächste Tage“ und der Tag dieses Stands (keine Termine, damit sie auch ohne Netz oben stehen), Zeitpunkt der letzten Aktualisierung. Büro und Admin bekommen die volle Liste.
- Wird bei jedem Online-Aufruf der Meldungen vollständig ersetzt und beim Abmelden zusammen mit der Outbox gelöscht, ebenso sobald eine andere Person auf dem Handy angemeldet ist. Listen älter als 14 Tage werden nicht mehr angezeigt und gelöscht.
- Nicht zusätzlich verschlüsselt. Schutz: Geräteverschlüsselung und Bildschirmsperre (Betriebsregel für Firmenhandys; private Handys kann der Betrieb nicht aus der Ferne löschen), kurze Höchstdauer, Löschen beim Abmelden.
- Gesendet wird nur unter der Person, die erfasst hat, und erst, wenn sie angemeldet ist.

## Aushänge

Nach [ADR 0028](adr/0028-aushaenge.md):

- Gespeichert werden Überschrift, Text, angeheftet, „gilt bis“. **Kein Verfasser, keine Lesebestätigung je Person.** Wer Aushänge schreibt, sieht nur, wie viele Personen die Liste seitdem geöffnet haben. „Neu“ über den eigenen Zeitpunkt in `inbox_reads` (siehe Handy).
- Das Formular bittet, keine Gesundheits- oder Privatangaben über Personen einzutragen.
- **Bild** (optional, eins): nur Sachbilder. Das Formular bittet, keine erkennbaren Personen, Kennzeichen, privaten Angaben oder Kundendaten zu zeigen; eine automatische Erkennung gibt es nicht. Neu erzeugt ohne EXIF/GPS (auf dem Gerät und noch einmal auf dem Server), kein ursprünglicher Dateiname. Sehen können es alle im Betrieb, nur angemeldet und über signierte Adressen (120 s, bei jedem Abruf neu geprüft). Keine Statistik über Aufrufe.
- Push an alle ohne Inhalt („Es gibt einen neuen Aushang vom Büro.“, nach einer Änderung nur auf Wunsch).
- **Löschfrist:** mit „gilt bis“ am Folgetag samt Bild (Job, auch bei ausgeschaltetem Modul). Ohne Datum bis zum Löschen durch Büro/Admin. Ersetzte und entfernte Bilder werden sofort gelöscht, bei einem Speicherfehler beim nächsten Job-Lauf (alle 15 min); Reste abgebrochener Uploads nach einer Stunde.

## Sicherheitsunterweisung

Nach [ADR 0035](adr/0035-sicherheitsunterweisung.md). Zweck: Unterweisungspflicht erfüllen und nachweisen (§ 12 ArbSchG, § 4 DGUV Vorschrift 1, § 14 GefStoffV). Nicht zur Beurteilung nutzen.

| Datenkategorie | Inhalt | Wer sieht es | Löschfrist (Job, auch bei ausgeschaltetem Modul) |
|---|---|---|---|
| Zuweisung | Person, Thema, Termin, eigener Abstand, letzter Hinweis | Recht `training.view` (Standard Admin, Büro, Geschäftsführung); die Person: eigene | mit dem Entfernen oder mit der Person |
| Gespräch | Person, Thema, Tag, unterweisende Person | wie Zuweisung | Ende des dritten Folgejahres |
| Nachweis | bestanden am, unterschrieben am, Unterschrift als Bild (oder „per Knopf bestätigt“), Papierliste abgelegt am, storniert am | wie Zuweisung | Ende des dritten Folgejahres; ohne Unterschrift nach einem Jahr |
| Rückfrage | Frage, Antwort | nur `training.instruct` (Standard Admin, Büro) und die fragende Person, **nicht** die Geschäftsführung | 30 Tage nach der Klärung |

- **Nie gespeichert:** Punkte, Antworten, Anzahl der Versuche, Dauer, Zeichenbewegung der Unterschrift, Geburtsdatum. Für Jugendliche trägt das Büro nur einen kürzeren Abstand ein.
- Keine Auswertung je Person, keine Rangliste, kein Vergleich. Die Übersicht zeigt nur den aktuellen Stand je Thema.
- Falsche Nachweise werden storniert, nicht verändert. Ausgaben als PDF und Änderungen stehen im Protokoll (nur IDs).
- Pushes nennen weder Thema noch Inhalt noch Namen. Sie sind Pflicht, Ruhezeiten gelten.
- Lernpakete laufen abgeschottet: keine Verbindung nach außen, keine Personendaten an das Paket. Der Zwischenstand liegt nur im Browser-Fenster (`sessionStorage`) und wird beim Abmelden gelöscht.
- Ein Video-Link öffnet erst nach Tipp in einem neuen Fenster beim Anbieter.
- Begründung der Frist: Eine jährliche Unterweisung belegt höchstens das folgende Jahr, Ansprüche verjähren regelmäßig nach drei Jahren zum Jahresende (§§ 195, 199 BGB). Eine allgemeine gesetzliche Aufbewahrungsfrist gibt es nicht. Verlangt die Berufsgenossenschaft mehr, Nachweise als PDF ablegen.
- **Mitbestimmung:** In Betrieben mit Betriebsrat vor dem Einschalten vereinbaren (§ 87 Abs. 1 Nr. 6 BetrVG).

## Suche

- Sucht nur in dem, was die Person ohnehin sehen darf (App-Rechte und RLS): Bereiche, Baustellen (Nummer, Bezeichnung, Ort; ohne Straße und Kunde), Meldungen (Text, Antwort, Baustelle), gültige Aushänge.
- **Nicht nach Personen:** Name der meldenden Person ist kein Suchfeld (kein Filter nach Person).
- Der Suchtext wird nicht gespeichert, nicht protokolliert und nicht geloggt. Werden fremde Meldungen angezeigt, steht das wie bei der Liste im Audit-Log (nur Anzahl).

## WinWorker-Import

- Nur Felder aus dem Vertrag `@malerhub/shared/winworker-import` (unbekannte Felder werden abgelehnt). Mitarbeitende: externe ID, Personalnummer, Vor-/Nachname, aktiv – keine Kontakt-, Geburts- oder Lohndaten. Kunden: nur ID + Name und nur mit aktiver Baustelle.
- **Seit Vertrag v1.1** (siehe unten, „Einteilung, Ansprechpartner, Leistungen“): Einteilung, Ansprechpartner, Leistungen und Material je Baustelle.
- Nur aktive Mitarbeitende und Baustellen werden übertragen; Ausgeschiedene fehlen im nächsten Schnappschuss.
- Staging (`import_staging_rows`): je Entität nur der neueste übernommene Schnappschuss (bei `held` zusätzlich der zurückgehaltene); ältere werden beim nächsten vollständigen Lauf gelöscht, unvollständige nach 24 h. Kein Lesezugriff für die App.
- Übernahme in `customers`/`sites` ([ADR 0024](adr/0024-stammdaten-uebernahme.md)): Kundennamen sehen nur Admin, Büro und Geschäftsführung, nie die Baustelle; das Ansehen wird protokolliert (nur Anzahl). **Kunden ohne aktive Baustelle (fehlen im neuen Stand) werden gelöscht.** Baustellen werden nur inaktiv gesetzt. Die Baustelle sieht Straße und PLZ nur für Baustellen, auf denen sie eingeplant ist (siehe unten, [ADR 0032](adr/0032-adresse-fuer-eingeplante-baustellen.md)).
- Sync-Logs und Logs des Übernahme-Jobs enthalten nur Entitäten und Anzahlen.

### Einteilung, Ansprechpartner, Leistungen und Material (WinWorker, ADR 0032)

| Datenkategorie | Inhalt | Zweck | Wer sieht es | Speicherdauer |
|---|---|---|---|---|
| Einteilung (`site_assignments`) | Verweis Mitarbeiter, Verweis Baustelle, Tag von/bis (keine Uhrzeit, keine Stunden) | „Meine Baustellen“, Reihenfolge der Auswahl in „Neue Meldung“, Sichtbarkeit von Adresse und Ansprechpartner | Admin, Büro, Geschäftsführung: alle; Baustelle: nur die eigene | zuletzt übernommener Schnappschuss, Zeitfenster heute −7 bis +28 Tage; Fehlendes wird beim nächsten Lauf gelöscht |
| Ansprechpartner (`site_contacts`) | Name und eine Telefonnummer (Mobil, sonst Festnetz) der Kontaktperson des Kunden | Baustelle erreichen | Admin, Büro, Geschäftsführung: alle; Baustelle: nur bei eigener Einteilung heute bis +7 Tage; Ansehen wird protokolliert (nur Anzahl) | zuletzt übernommener Schnappschuss, nur laufende Baustellen |
| Leistungen, Material (`site_items`, `site_materials`) | Ordnungszahl, Titel, Kurztext, Menge, Einheit; Material aufsummiert. Keine Preise, kein Langtext, keine Lieferanten | Arbeit auf der Baustelle, Material melden | wie die Baustelle (Baustelle: aktive Baustellen) | zuletzt übernommener Schnappschuss |
| Mitarbeitende (`employees`) | externe ID, Personalnummer, Vor-/Nachname, aktiv | Auswahl bei der Zuordnung | Admin, Büro | zuletzt übernommener Schnappschuss; Ausgeschiedene fehlen im nächsten Stand und werden gelöscht |
| Zuordnung Person ↔ Mitarbeiter (`employee_links`) | App-Konto und externe ID des Mitarbeiters | „Meine Baustellen“ | Admin, Büro: alle; die Person: die eigene | bis zum Lösen (Admin, Büro) oder mit der Person; Setzen und Lösen im Protokoll (nur IDs) |

- Die Einteilung dient nur der Anzeige und der Sichtbarkeit. **Keine Auswertung je Person**, keine Zähler, Ranglisten oder Stunden; Geodaten und Zeiterfassung werden nicht gelesen.
- Adresse: Straße und PLZ sehen Mitarbeitende nur, wenn sie heute oder in den nächsten 7 Tagen auf der Baustelle eingeplant sind. Die Spalten sind auf Datenbankebene für die Baustelle lesbar (Zeile = aktive Baustelle) und werden von den Service-Funktionen verborgen; der Ansprechpartner ist zusätzlich per RLS auf eingeplante Baustellen begrenzt.
- Nicht übernommen: E-Mail, Fax, Adresse und Funktion der Ansprechpartner, Telefonnummern von Kollegen, Stunden, Preise.
- „Meine Daten herunterladen“ (Auskunft) enthält die Zuordnung zum WinWorker-Mitarbeiter und die eigene Einteilung (nur eigene Zeilen).

## Audit-Log

- **Zweck:** nur Datenschutzkontrolle, also nachvollziehen, wer sensible Daten angesehen oder geändert hat (Art. 5 Abs. 2, Art. 32 DSGVO). **Keine Leistungs- oder Verhaltenskontrolle:** keine Auswertung, Zählung oder Filter je Person; lesen darf nur `admin`.
- Gespeichert werden Zeitpunkt, handelnde Person (ID), Aktion, Bereich und IDs; keine Inhalte.
- **Löschfrist: 12 Monate.** Ein täglicher Job (03:15) löscht ältere Einträge in jedem Betrieb, auch in gesperrten; ins Log schreibt er nur die Anzahl. Die App selbst darf Einträge nicht löschen oder ändern; der Job sieht nur abgelaufene Einträge des jeweiligen Betriebs und nur die Spalten, die er zum Löschen braucht (RLS, Test).
- Begründung: Die DSGVO nennt keine feste Frist, verlangt aber eine festgelegte und begründete (Speicherbegrenzung, Art. 5 Abs. 1 lit. e; Rechenschaftspflicht, Art. 5 Abs. 2). Zwölf Monate decken den üblichen Zeitraum ab, in dem ein unberechtigter Zugriff auffällt und geklärt wird (z. B. Auskunftsersuchen, Beschwerde, interne Prüfung). Die Frist orientiert sich an der verbreiteten Praxis und an Empfehlungen, Protokolldaten nicht länger als etwa ein Jahr aufzubewahren; die Fundstelle bestätigt der Datenschutzbeauftragte. § 76 Abs. 4 BDSG (Ende des Folgejahres) gilt nur für Behörden im Strafverfolgungsbereich und ist hier nicht anwendbar.
- **Mitbestimmung:** Das Audit-Log ist eine technische Einrichtung, die Verhalten erfassen kann. In Betrieben mit Betriebsrat ist die Einführung mitbestimmungspflichtig (§ 87 Abs. 1 Nr. 6 BetrVG); Zweck, Zugriff und Frist gehören in die Betriebsvereinbarung.
- Frist am 2026-12-16 vom Projektverantwortlichen freigegeben. Ein Betrieb mit eigenem Datenschutzbeauftragten oder Betriebsrat sollte sie dort bestätigen lassen.

## Logs

- Keine personenbezogenen Daten in Logs (keine Namen, E-Mails, Telefonnummern, Fotos, Tokens). IDs sind erlaubt.
- Fehlermeldungen an Clients ohne interne Details.

- Produktion: Caddy ohne Zugriffslogs, Postgres-Log ohne `DETAIL` (keine Werte aus Constraint-Fehlern), Container-Logs rotiert (50 MB je Dienst). Protokolle des Betriebssystems enthalten IP-Adressen aus SSH-Zugriffen und bleiben höchstens 14 Tage. Alles liegt auf der verschlüsselten Platte ([ADR 0040](adr/0040-ganze-platte-verschluesseln.md)).

## Entwicklung und Tests

- **Keine echten Kundendaten** in Entwicklung, Tests, CI oder Fremddiensten. Nur generierte Daten (`packages/db/src/seed.ts`, Domain `example.test`).
- Seed ist in Produktion gesperrt.
- Next.js-Telemetrie aus (`NEXT_TELEMETRY_DISABLED=1`).

## Konto, Auskunft und weitere Regeln

- **Personen löschen** (Team, nur Admin): erst sperren, dann endgültig löschen. Anmeldedaten, Einladungen, Push-Abos und Fahrer-Eintrag gehen mit; das Protokoll behält nur die ID. Nicht möglich, solange Führerscheinkontrollen bestehen (offene: erst als Fahrer entfernen, Fotos werden gelöscht; geprüfte: Aufbewahrungsfrist, die Person bleibt bis dahin gesperrt) oder Nachweise und Gespräche der Unterweisung aufbewahrt werden. Sperren meldet sofort auf allen Geräten ab.
- **Mein Konto** (`/konto`, jede Person): zeigt Name, E-Mail, Rolle, Betrieb, eigene Anmeldungen und Passkeys (Auskunft im Alltag, Art. 15 DSGVO; vollständige Auskunft weiter über den Betrieb). Anmeldungen ohne Zeiten, IP oder Gerät: die App darf Zeitstempel von Sitzungen nicht lesen (keine Login-Auswertung). „Auf allen anderen Geräten abmelden“ löscht nur eigene Sitzungen und wird ohne Inhalte protokolliert. „Meine Daten herunterladen“ (`/konto/daten`) gibt alle eigenen Daten als JSON aus (Art. 15 Abs. 3, Art. 20): Konto, Anzahl Anmeldungen und Push-Geräte, Passkeys, eigene Führerscheinkontrollen (ohne Fotos, nur Anzahl), eigene Meldungen samt Antwort, eigene Erinnerungen (Zeitpunkt, Art und Baustelle der Meldung, nie fremder Text), eigene Unterweisungen (Zuweisungen, Gespräche, Nachweise, Rückfragen; das Bild der Unterschrift steht im PDF-Nachweis unter „Unterweisungen“) und die Zeitpunkte „zuletzt angesehen“. Nie Daten anderer Personen außer dem Namen der prüfenden oder unterweisenden Person; Download wird protokolliert (`export`/`user`, ohne Inhalte), Dateiname ohne Namen.
- **Protokoll** (`/verwaltung/protokoll`): nur Admin, zeigt wer wann welchen Bereich angesehen/geändert hat, ohne Inhalte und ohne Auswertung oder Filter pro Person. Das Ansehen selbst wird protokolliert.
- Löschkonzept je Modul. Backups halten gelöschte Daten noch bis zu rund 37 Tage; Lösch-Jobs müssen nach einem Restore erneut laufen ([backup.md](backup.md)).
- Verzeichnis von Verarbeitungstätigkeiten, AV-Verträge (Hoster, Anbieter des Object Storage, SMTP-Anbieter mit EU-Verarbeitung, Anbieter der Spracheingabe) – organisatorisch, außerhalb des Repos.
