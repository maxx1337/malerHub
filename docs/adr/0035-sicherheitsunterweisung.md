# 0035 Sicherheitsunterweisung: Nachweis je Person, SCORM-Pakete im abgeschotteten Rahmen

**Status:** angenommen, umgesetzt (2026-12-24). Ergänzt [0019](0019-hintergrund-jobs.md) und [0031](0031-konfigurierbare-rechte.md). Enge Ausnahme von „Keine Leistungs-/Verhaltenskontrolle“, vom Projektverantwortlichen freigegeben. Ersetzt den Plan, H5P einzubauen.

**Kontext:** Arbeitgeber müssen unterweisen, vor Beginn der Tätigkeit und danach regelmäßig (§ 12 ArbSchG; mindestens jährlich nach § 4 DGUV Vorschrift 1, dort auch die Pflicht zur Dokumentation; bei Gefahrstoffen mündlich und mit Unterschrift, § 14 GefStoffV). Ein Nachweis geht nur je Person. Zugleich soll die App niemanden bewerten. Fertige Inhalte der Berufsgenossenschaften gibt es als SCORM-Pakete, kaum als H5P. Solche Pakete sind fremder Programmcode.

**Entscheidung:**
- **Gespeichert je Person:** Thema, bestanden am, Gespräch (Tag, unterweisende Person), Unterschrift (Bild oder Bestätigung per Knopf) und Tag. **Nie gespeichert:** Punkte, Antworten, Anzahl der Versuche, Dauer. Keine Rangliste, keine Zahlen je Person, keine Nutzung zur Beurteilung.
- **Ablauf:** Inhalt (Text mit Quiz oder Lernpaket), Gespräch, Unterschrift. Das Gespräch ist je Thema abschaltbar, bei Gefahrstoffen nie. Bestätigen kann es nur eine berechtigte Person und nie für sich selbst. Je Thema lässt sich zusätzlich eine Papierliste verlangen, falls Fachkraft oder Berufsgenossenschaft die Unterschrift auf dem Bildschirm nicht genügt.
- **Abstand** 1 bis 12 Monate je Thema, je Person ein eigener (z. B. 6 Monate unter 18, § 29 JArbSchG). Ein Geburtsdatum speichert die App nicht.
- **Rückfragen** sehen nur Personen mit `training.instruct`, nicht die Geschäftsführung.
- **SCORM 1.2 statt H5P:** eigene kleine Schnittstelle, die nur den Stand „bestanden/abgeschlossen“ weitergibt. Kein LMS, keine neue Bibliothek außer `fflate` (MIT) zum Entpacken.
- **Abschottung:** Das Paket läuft in `iframe sandbox="allow-scripts"` ohne eigenen Ursprung: keine Cookies, kein Zugriff auf App, Kamera oder Speicher. Die CSP der Antwort (`sandbox`, `default-src` nur auf den eigenen Paketpfad) sperrt auch jede Verbindung nach außen und gilt ebenso beim direkten Aufruf. Da der Rahmen keine Cookies schickt, steht im Pfad ein befristeter Schlüssel, den nur Seiten nach geprüfter Anmeldung und Zuweisung ausgeben.
- **Upload** in Teilen zu 4 MB, danach Prüfung auf dem Server: feste Grenzen für Größe und Anzahl, nur bekannte Dateitypen, sichere Pfade, Größenangaben im Archiv gelten nicht als vertrauenswürdig.
- **Standardthemen:** MalerHub bringt selbst geschriebene Texte mit Quiz mit (`modules/training/templates.ts`), allgemein für Malerbetriebe, Fakten nach den Regeln der BG BAU. Das Büro übernimmt sie als Entwurf unter „Themen“, „Standardthemen“. Veröffentlichen muss immer ein Mensch, weil die Texte zur eigenen Gefährdungsbeurteilung passen müssen. Vorhandene Themen erkennt die App am Namen und ändert sie nie.
- **Fremde Lernpakete nur als Link:** Die BG RCI bietet kostenlose SCORM-Pakete an, erlaubt aber keine Weitergabe an Dritte ([Bedingungen](https://lernportal.bgrci.de/goto.php/cat/152480), geprüft 2026-12-24). Der Betrieb lädt sie selbst herunter und hoch. Die Pakete der BG ETEM sind nur für deren Mitgliedsbetriebe und deshalb nicht verlinkt.
- **Fristen:** Nachweise bis Ende des dritten Jahres, Rückfragen 30 Tage nach der Klärung ([privacy.md](../privacy.md#sicherheitsunterweisung)).

**Alternativen:**
- *H5P:* kaum fertige Inhalte zur Arbeitssicherheit, Server-Bibliothek GPL-3.0.
- *Moodle, ILIAS:* eigenes System mit eigenen Konten und Betrieb, für wenige Themen zu groß.
- *Pakete auf eigener Domain statt `sandbox`:* braucht DNS und Zertifikat je Installation und schützt hier nicht besser.
- *Unterschrift nur auf Papier:* vom Auftraggeber verworfen, bleibt aber je Thema einschaltbar.

**Folgen:**
- Das Ergebnis eines Lernpakets meldet der Browser. Wer sich auskennt, kann es fälschen. Verlässlich sind das Gespräch und die Unterschrift; das Quiz prüft dagegen der Server.
- Ein Paket, dessen innerer Rahmen eigene Funktionen des äußeren direkt aufruft, läuft nicht. Die Vorschau zeigt das, bevor veröffentlicht wird.
- Der Lernstand im Paket bleibt nur bis zum Schließen des Fensters auf dem Gerät (`sessionStorage`).
- Wer Pakete hochlädt, braucht die Nutzungsrechte. MalerHub liefert keine fremden Inhalte mit.
- Ändern sich Regeln oder Links, müssen `templates.ts` und `free-packages.ts` nachgezogen werden. Bereits übernommene Themen ändert das nicht, sie gehören dem Betrieb.
- Lernpakete liegen im Dateispeicher und nicht im Backup. Nach Verlust neu hochladen.
- In Betrieben mit Betriebsrat ist die Einführung mitbestimmungspflichtig (§ 87 Abs. 1 Nr. 6 BetrVG). Unterweisung und Prüfung der Texte bleiben Aufgabe des Betriebs.
