# 0025 Modul Meldungen (Mangel, Schaden, Material)

**Status:** angenommen, umgesetzt (2026-12-15). Ergänzt [0017](0017-pwa-offline-push.md), [0019](0019-hintergrund-jobs.md), [0024](0024-stammdaten-uebernahme.md).

**Kontext:** Die Baustelle meldet heute Mängel, Schäden und fehlendes Material per Anruf oder WhatsApp an das Büro. Das geht unter, Fotos liegen in privaten Chats, und es ist unklar, was erledigt ist. Baustellen gibt es seit ADR 0024 in der App.

**Entscheidung:**
- **Modul `reports`** (Route `/meldungen`, pro Betrieb einschaltbar). Eine Meldung hat Art (`material` Material fehlt, `defect` Mangel, `damage` Schaden, `concern` Bedenken, `obstruction` Behinderung, `extra` Zusatzleistung, `other` Sonstiges; bei den drei VOB/B-Arten Hinweis auf die Anzeigepflicht für das Büro), Status (`open`, `in_progress`, `done`), kurzen Text (max. 1000 Zeichen), optional eine Baustelle und **höchstens ein Foto** (Kamera, Kamera-App oder Galerie, ohne EXIF, [ADR 0017](0017-pwa-offline-push.md)).
- **Offline über die Outbox:** Eine Meldung ist ein Outbox-Upload an `POST /api/meldungen` – mit oder ohne Foto (die Outbox sendet dafür jetzt auch Einträge ohne Datei). Idempotent über den Idempotency-Key (eindeutige Spalte). Ist die gewählte Baustelle beim Senden nicht mehr aktiv, wird die Meldung **ohne Baustelle** gespeichert statt verworfen.
- **Wer sieht was (RLS + App):** Jede Person meldet nur im eigenen Namen und nur zu Baustellen, die sie sehen darf (Policy prüft per Unterabfrage auf `sites`, die deren RLS unterliegt). Baustelle sieht nur **eigene** Meldungen. Admin, Büro und Geschäftsführung sehen alle (`reports.view`), Admin und Büro erledigen bzw. öffnen wieder (`reports.manage`, nur die Status-Spalten und die Antwort). Die App löscht nie.
- **Personenbezug minimal:** `created_by` (für „Meine Meldungen“ und Rückfragen; Büro sieht den Namen). Wird die Person gelöscht, bleibt die Meldung ohne Personenbezug (`ON DELETE SET NULL`). Wer erledigt hat, steht nur im Audit-Log, nicht in der Tabelle. **Keine Auswertung je Person** (keine Zählung, kein Filter nach Person).
- **Benachrichtigung:** Job `reports-tick` (sofort nach einer neuen Meldung, Queue `stately`, sonst alle 15 min) schickt aktiven Admins und Büro einen Push „Es gibt N neue Meldung(en) von der Baustelle“ – ohne Inhalt und ohne Namen, nicht für eigene Meldungen, höchstens einmal (`notified_at` wird vor dem Senden bedingt gesetzt; schlägt das Senden fehl, wird nicht wiederholt – lieber ein Hinweis zu wenig als doppelte). `job_service` liest dafür zusätzlich `users.role_key`.
- **Löschfrist:** Erledigte Meldungen werden **90 Tage nach dem Erledigen** samt Foto gelöscht (Job; erst Zeile, dann Datei, verwaiste Dateien nach 1 h) – in **allen** Betrieben, auch gesperrten oder mit ausgeschaltetem Modul. Offene bleiben, bis das Büro sie erledigt.
- **Protokoll:** Ansehen der Liste fremder Meldungen (`view`/`report`, nur Anzahl), Erledigen/Wieder öffnen (`update`/`report`) und Ansehen fremder Meldungsfotos (`view`/`report_photo`), nur IDs.

**Folgen:**
- Migrationen 0027/0028, Rechte `reports.view`, `reports.manage`, Modul in Seed und `pnpm db:module`.
- Fotos liegen wie die Führerscheinfotos im Fotospeicher (nicht im Backup); Löschfrist ist vorerst fest im Code, nicht je Betrieb einstellbar.
- Endgültig abgelehnte Uploads (z. B. Modul inzwischen aus) zeigt das Formular als „nicht gesendet“; die Person meldet neu oder ruft an.
- Offen: Hinweis an die Baustelle, wenn eine Meldung ohne Baustelle gespeichert wurde, weil diese inzwischen abgeschlossen war; Zuständigkeit/Weiterleitung (z. B. Material an Lager), mehrere Fotos.

**Ergänzung (2026-12-17): Rückmeldung an die Baustelle.**
- Beim Erledigen kann das Büro eine kurze **Antwort** (`reply`, max. 500 Zeichen, freiwillig) mitgeben. Die meldende Person sieht sie bei „Meine Meldungen“, das Büro in der Liste. Wieder öffnen löscht die Antwort. Die Antwort wird mit der Meldung gelöscht (90 Tage nach dem Erledigen). Recht: `reports.manage`, Spalte `reply` (Grant), beim Anlegen muss sie leer sein (Policy).
- Die meldende Person bekommt per Job `reports-tick` einen Push „Das Büro hat Ihre Meldung erledigt.“ (bzw. „N Ihrer Meldungen“), **ohne Inhalt und ohne Antworttext**, einmal je Erledigung (`done_notified_at`, nur `job_service` darf es setzen), nur für Erledigungen der letzten 24 h, nur an aktive Personen.
- Wer erledigt hat, steht weiterhin nur im Audit-Log. Migrationen 0035/0036.

**Ergänzung (2026-12-31):** Push auch bei „In Arbeit“ (meldende Person) und einmal nach 3 Tagen offen (Admin/Büro), Lesehäkchen an der eigenen Meldung ([ADR 0043](0043-weitere-pushes-und-lesehaekchen.md)).
