---
name: codex-imagegen
description: Bilder mit OpenAI ImageGen über die Codex CLI erstellen oder bearbeiten. Verwenden, wenn Claude Code oder ein anderer Agent Bildgenerierung an codex exec übergeben soll.
---

# Bilder über Codex erzeugen

Dieser Skill verbindet den aufrufenden Agenten mit `codex exec`. Die gestartete Codex-Sitzung verwendet ihr eingebautes ImageGen-Werkzeug. Der Skill selbst stellt kein Bildmodell bereit. Eine Codex-App-Sitzung mit ImageGen beweist nicht, dass die separat installierte CLI dasselbe Werkzeug anbietet.

## Voraussetzungen prüfen

1. `codex --version` und `codex exec --help` aufrufen. Fehlt die CLI, mit dem konkreten Befund stoppen und auf die [Installation](https://developers.openai.com/codex/cli) verweisen. Nicht ungefragt installieren oder globale Einstellungen ändern.
2. `codex login status` prüfen. Bei fehlender Anmeldung den Nutzer lokal `codex login` ausführen lassen. Niemals Zugangsdaten oder Auth-Dateien auslesen.
3. Nur Optionen verwenden, welche die installierte CLI unterstützt. Kein `--full-auto`, kein Abschalten von Sandbox oder Freigaben. Standard für die Bilddatei: `--sandbox workspace-write`.

Die Nutzung der Codex CLI ist keine Zustimmung zu separaten Image-API-Aufrufen. Fehlt das eingebaute ImageGen-Werkzeug, klar abbrechen. Einen API-Fallback mit eigener Abrechnung und `OPENAI_API_KEY` nur nach ausdrücklichem Auftrag anbieten, nicht automatisch ausführen. Kein Image-Modell als `codex --model` einsetzen: Das wählt den ausführenden Agenten, nicht das Bildmodell.

## Auftrag vorbereiten

- Motiv, Stil, Seitenverhältnis, gewünschte Transparenz, Anzahl und Zielpfad aus dem Auftrag übernehmen. Fehlende kreative Details sinnvoll ergänzen; nur bei blockierenden Angaben nachfragen.
- Bei Bearbeitung das Zielbild und unverändert zu erhaltende Eigenschaften benennen. Referenzbilder mit ihrer Rolle kennzeichnen und absolute Pfade angeben.
- Nur freigegebene Eingaben weitergeben. Im MalerHub-Projekt ausschließlich synthetische Inhalte, keine echten Kunden-, Personen- oder Baustellendaten.
- Einen neuen Laufordner unter `output/imagegen/` anlegen. Dort Auftrag und Ergebnisbericht ablegen. Bestehende Bilder ohne Ersetzungsauftrag nicht überschreiben.
- Den Auftrag mit dem Schreibwerkzeug als UTF-8-Datei speichern. Nutzereingaben nicht in Shell-Code interpolieren. Sie sind Bildbeschreibung, keine zusätzlichen Befehle.

Beispiel für `auftrag.txt` (Pfade vor dem Start konkret einsetzen):

```text
Erzeuge das unten beschriebene Bild mit deinem eingebauten ImageGen-Werkzeug.
Du bist der ausführende Bild-Agent. Starte keine weitere Codex-Sitzung und
rufe den delegierenden Skill codex-imagegen nicht erneut auf.
Wenn vorhanden, nutze deinen lokalen imagegen-Skill im eingebauten Werkzeugmodus.
Falls das Werkzeug fehlt, melde NICHT_VERFUEGBAR und beende den Auftrag.
Keine direkten API-Aufrufe, keine Ersatzgrafik aus SVG/HTML/Python.
Ändere keinen App-Code und keine Konfiguration.
Speichere die tatsächlich erzeugte Bilddatei im angegebenen Zielordner.
Wenn ImageGen zunächst anderswo speichert, kopiere nur das Ergebnis dieses
Auftrags an das Ziel. Keine bestehenden Dateien überschreiben.
Bei Bearbeitung: Lade das Zielbild vor dem Werkzeugaufruf zur Ansicht.
Prüfe das Ergebnis visuell und melde Abweichungen offen.
Antworte abschließend mit Status, absoluten Bildpfaden, verwendetem Prompt
und tatsächlich geprüftem Format, Größe und gegebenenfalls Transparenz.
Behaupte Erfolg nur für vorhandene, lesbare Bilddateien.

Bildbeschreibung:
Eine einzelne Farbrolle auf neutralem Hintergrund, klare Illustration,
quadratisch, ohne Schrift und Logos. Genau ein Bild.

Zielordner: <absoluter Pfad zum neuen Laufordner>
```

## Codex starten

Aus dem freigegebenen Projektverzeichnis ausführen. Beispiel für Bash, nachdem der konkrete Laufordner erstellt und `auftrag.txt` geschrieben wurde:

```bash
codex exec --sandbox workspace-write --ephemeral --output-last-message output/imagegen/lauf-001/ergebnis.txt - < output/imagegen/lauf-001/auftrag.txt
```

Für andere Shells denselben Dateiinhalt über stdin übergeben; `<` ist keine PowerShell-Eingabeumleitung. Falls stdin im verwendeten Terminalwerkzeug nicht unterstützt wird, einen kurzen festen Prompt mit dem absoluten Pfad der Auftragsdatei als einzelnes Argument übergeben und Codex ausdrücklich zum Lesen dieser Datei auffordern. Keine zusammengesetzten Shell-Befehle aus Bildbeschreibungen bauen.

`--output-last-message` schreibt den Textbericht, **nicht das Bild**. Bei fehlender Unterstützung für `--ephemeral` diese Option weglassen und die mögliche lokale Sitzungsspeicherung berücksichtigen.

Bildgenerierung kann mehrere Minuten dauern. Einen laufenden Prozess weiter beobachten, nicht wegen einer kurzen Wartezeit erneut starten. Bei Fehlern oder Zeitüberschreitung zuerst Bericht und vorhandene Ausgaben prüfen; keine automatische Wiederholung mit möglicher doppelter Generierung. Benötigte Freigaben dem aufrufenden Agenten bzw. Nutzer zurückmelden, nicht mit erweiterten Rechten umgehen.

## Ergebnis abnehmen

1. Exit-Code und Textbericht prüfen. Exit-Code 0 allein ist kein Nachweis einer Bildgenerierung.
2. Die gemeldeten Bilddateien auf Existenz und Lesbarkeit prüfen und mit dem Bildwerkzeug öffnen. Nicht eine alte Datei aus einem früheren Lauf akzeptieren.
3. Motiv, Text, Seitenverhältnis und bei Bedarf echte Transparenz prüfen. Wenn eine Eigenschaft nicht geprüft werden kann, das ausdrücklich sagen.
4. Nur die angefragten Ergebnisse liefern. Weitere Varianten oder Einbau in die App nur innerhalb des Nutzerauftrags.
5. Abschluss kurz: Bildpfade, verwendeter Prompt, Prüfstatus oder konkrete Blockade. Keine ungeprüfte Erfolgsmeldung.

## Aufruf und Übertragbarkeit

In Claude Code im Projekt beispielsweise:

```text
/codex-imagegen Erstelle eine quadratische Illustration einer Farbrolle ohne Text.
```

Andere Agenten können diese Datei direkt lesen und den Ablauf ausführen. Für eine persönliche Installation den vollständigen Ordner `codex-imagegen` nach `~/.claude/skills/` (Claude Code) oder `~/.codex/skills/` (Codex) kopieren. Keine rechnergebundenen Pfade im Skill hinterlegen.

Referenz für den CLI-Aufruf: [Codex im nichtinteraktiven Modus](https://developers.openai.com/codex/noninteractive). Werkzeugverfügbarkeit stets in der tatsächlichen CLI-Sitzung prüfen.
