# 0032 Adresse und Ansprechpartner für eingeplante Baustellen

**Status:** angenommen (2026-12-20, vom Projektverantwortlichen freigegeben). Ergänzt [0024](0024-stammdaten-uebernahme.md) und [0013](0013-winworker-sync-vertrag.md).

**Kontext:** Nach ADR 0024 sehen Mitarbeitende (Rolle `worker`) weder Straße noch PLZ einer Baustelle, weil das bei Privatkunden die Wohnadresse ist. Dadurch fehlt „Navigation starten“ genau dort, wo es gebraucht wird. WinWorker kennt die Einteilung (wer ist wann auf welcher Baustelle, `Projekte.RessourcenEinteilung`, siehe [winworker-analyse.md](../winworker-analyse.md), Abschnitt 4a).

**Entscheidung:**
- **Regel „eingeplant“:** Eine Person ist auf einer Baustelle eingeplant, wenn sie heute oder in den nächsten 7 Tagen (Kalendertage, Europe/Berlin) dort eine Einteilung hat. Nur dann sieht sie **Straße, PLZ** und den **Ansprechpartner** der Baustelle (Name, Telefon). Büro, Geschäftsführung und Admin sehen beides immer. Die Regel steht an zwei Stellen und ist je Stelle getestet: in der RLS-Policy `site_contacts_select_worker` und in den Service-Funktionen (`server/site-plan.ts`, `server/sites.ts`).
- **Zuordnung Konto ↔ Mitarbeiter:** Tabelle `employee_links` (eine Person gehört zu höchstens einem Mitarbeiter und umgekehrt). Gesetzt und gelöst nur von Admin und Büro auf der Team-Seite (Vorschlag per Namensgleichheit, nie automatisch), mit Audit-Eintrag (nur IDs). Der Mitarbeiter-Schnappschuss liegt in `employees` (externe ID, Personalnummer, Name, aktiv); nur Admin und Büro lesen ihn.
- **Import-Vertrag v1.1, additiv:** neue optionale Entitäten `assignments`, `siteContacts`, `siteItems`, `siteMaterials` ([winworker-import.ts](../../packages/shared/src/winworker-import.ts)). Bestehende Entitäten und Felder bleiben unverändert. Alte Sync-Dienste schicken die neuen Entitäten nicht; die App behält dann deren Stand. **Ausrollen: erst die App, dann der Sync-Dienst** (eine ältere App lehnt unbekannte Entitäten mit 400 ab; der neue Sync-Dienst überspringt sie dann mit Warnung statt abzubrechen). Der „held“-Schutz gilt für die neuen Entitäten nicht (Zahlen schwanken von Natur aus und es wird nichts deaktiviert); leere Schnappschüsse sind gültig.
- **Datensparsamkeit:** Einteilung nur als Verweise und Tage (kein Uhrzeitfeld, keine Stunden), Zeitfenster heute −7 bis +28 Tage, nur laufende Baustellen, nur aktive Mitarbeitende, nur Personen (keine Geräte). Ansprechpartner nur Name und eine Telefonnummer (Mobil, sonst Festnetz), nur laufende Baustellen. Leistungen und Material **ohne Preise**, Leistungen nur Kurztext (kein Langtext). Ansprechpartner werden beim Ansehen protokolliert (nur Anzahl).
- **Leistungen und Material:** nur aus dem eindeutig erteilten Hauptangebot der Baustelle (nicht storniert, kein Nachtrag, genau eines je Projekt, `Projekte.AuftragErteilt`). Für Baustellen ohne erteilten Auftrag (in der Testkopie 57 von 91) gibt es keine Leistungen: nicht raten. Nachträge sind nicht übernommen (offen, im Büro klären).
- **Speicherdauer:** jede der neuen Tabellen ist der zuletzt übernommene Schnappschuss. Was im nächsten Lauf fehlt, wird gelöscht; Einteilung hat dadurch höchstens das Zeitfenster (−7 bis +28 Tage). Die Zuordnung `employee_links` bleibt bis zum Lösen oder mit der Person.
- **Keine Auswertung je Person:** Einteilung wird nur zur Anzeige „Meine Baustellen“ und für die Sichtbarkeit genutzt, nie ausgewertet (keine Zähler, Ranglisten, Stunden).

**Alternativen:**
- *Adresse für alle Mitarbeitenden:* verworfen (Wohnadressen von Privatkunden).
- *Zuordnung über E-Mail oder Personalnummer:* verworfen. Beides ist nicht verlässlich gepflegt (E-Mail freiwillig, Personalnummer bei 9 von 28 Mitarbeitenden), Namensgleichheit nur als Vorschlag.
- *Adresse in eigene Tabelle auslagern (Spaltenschutz in der DB):* größerer Umbau. Die Adressspalten bleiben wie bisher für die Baustelle per RLS lesbar und werden in den Service-Funktionen verborgen (so schon seit ADR 0024); ein Wechsel auf harten Spaltenschutz bleibt möglich.
- *Neuestes Angebot als Leistung raten:* verworfen (nicht verlässlich).

**Folgen:**
- Neue Tabellen `employees`, `employee_links`, `site_assignments`, `site_contacts`, `site_items`, `site_materials` (RLS, FORCE RLS, Migrationen 0048/0049). Geschrieben nur vom Job `winworker-apply` (`job_service`), der jetzt auch Mitarbeitende übernimmt.
- Die Baustellenseite zeigt „Navigation starten“, sobald Straße und PLZ sichtbar sind, also auch für eingeplante Mitarbeitende.
- Neue Daten fließen noch nicht in „Meine Daten herunterladen“ (Auskunft); siehe [aufgaben.md](../aufgaben.md).
