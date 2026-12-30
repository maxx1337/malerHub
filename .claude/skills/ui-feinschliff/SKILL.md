---
name: ui-feinschliff
description: UI in MalerHub fertig machen statt nur bauen. Design-Vertrag festlegen, alle Zustände (Laden, leer, Fehler, offline) abdecken, Einheitslook vermeiden, mit Zählskript und gerenderter Prüfung (Android 412 px, iPhone 390 px, Desktop) abnehmen, Kritik in getrenntem Kontext. Nutzen, bevor eine neue oder geänderte Seite/Komponente als fertig gilt, für UI-Reviews und wenn eine Oberfläche "generisch" oder "unfertig" wirkt.
license: Apache-2.0 (siehe LICENSE und NOTICE)
---

# UI-Feinschliff

Ziel: keine generische KI-Oberfläche, sondern eine, die auf der Baustelle mit Handschuhen, im Büro und auf dem iPhone der Geschäftsführung funktioniert. Angelehnt an UIZZE `anti-ui-slop` (Apache-2.0, Herkunft in [NOTICE](NOTICE)), auf MalerHub zugeschnitten.

Projektregeln gehen vor: [AGENTS.md](../../../AGENTS.md) (Deutsch, einfache Sprache, große Touch-Ziele, keine Personendaten in Logs/Push). Gestaltungsideen liefern `frontend-design` und `ui-ux-pro-max`, Komponenten-API `vercel-composition-patterns`, Regelprüfung `web-design-guidelines`, Browser-Steuerung `webapp-testing`. Dieser Skill ist die **Abnahme**.

## Schnellweg (eine Seite oder Komponente)

1. **Vertrag** aufschreiben (siehe unten), 5 Zeilen reichen.
2. **Aufgabe zuerst:** Der erste Bildschirm zeigt ohne Klick, was hier zu tun ist, und die Hauptaktion. Nichts erfinden: keine Beispielkunden, Zahlen oder Funktionen, die es nicht gibt.
3. **Alle Zustände bauen:** Laden, leer, Fehler, Erfolg, dazu offline/ausstehend (Outbox), wo es vorkommt. Zerstörende Aktionen erst zeigen, wenn sie gebraucht werden.
4. **Zählen:** `node .claude/skills/ui-feinschliff/scripts/count-finish.mjs --radius 8,12,9999 <geänderte Dateien>` (Radien laut docs/design.md: 8, 12, voll). Ein Fehler im Zählergebnis wird behoben, nicht diskutiert.
5. **Rendern und Kritik im getrennten Kontext**, höchstens drei Runden (siehe unten).
6. **Übergabe ehrlich:** Route, Viewport, geprüfte Zustände, was offen ist.

Kleine technische Fixes brauchen nur Schritt 3, 4 und eine kurze Sichtprüfung.

## 1. Design-Vertrag

Vor dem Bauen festhalten (in der Antwort oder im PR-Text, nicht als neue Datei):

- **Wer:** Rolle (`worker` Baustelle/Android, `office` Büro/Desktop, `management` iPhone, `admin`).
- **Hauptaufgabe** in einem Satz, aus Sicht der Person ("Foto vom Schaden schicken").
- **Zustände**, die diese Seite wirklich hat.
- **Der übliche Einheitsentwurf** dieser Seitenart (z. B. "Kachel-Dashboard mit 4 Kennzahlen") und was diese Seite stattdessen zeigt. Bei MalerHub gilt außerdem: keine Auswertungen pro Person, keine Ranglisten, keine Bewegungsdaten.
- **System:** Tokens aus [docs/design.md](../../../docs/design.md): Akzent `accent` (Oxidrot, je Betrieb ersetzbar), Flächen `bg`/`surface`/`sidebar`/`surface-2`, Text `fg`/`muted`, Radius `rounded-xl` (12 px) plus 8 px und `rounded-full`, Grundschrift 1.125rem, Hauptknöpfe `min-h-14`, Icons `lucide-react`. Keine Tailwind-Palettenklassen. Semantische Farben (`danger`, `success`, `warning`, `info`) sind keine zweite Akzentfarbe.

## 2. Gegen den Einheitslook

Standardverbote. Ausnahme nur mit Begründung im Vertrag.

- Keine typischen KI-Effekte: lila/indigo Verläufe, Glas-Effekte auf jeder Karte, Glitzer, Konfetti.
- **Eine** Akzentfarbe auf allen Seiten, eingesetzt für Hauptaktion, aktiven Zustand, Fortschritt. Grautöne nur aus den Tokens (`surface`, `surface-2`, `line`, `muted`).
- **Eine** Radius-Skala, nie gemischt ohne Regel.
- Keine Emojis als Icons in Buttons, Überschriften, Navigation.
- **Eine** Beschriftung pro Absicht: nicht "Speichern" hier und "Übernehmen" dort. Bevorzugt kurze Verben in einfacher Sprache.
- Hervorhebung innerhalb der Schriftfamilie (fett), keine Fremdschrift für einzelne Wörter.
- Status nie nur über Farbe: immer Text oder Icon mit Text ("Hochgeladen", "Wartet auf Netz").

## 3. Zustände vollständig

Zuerst den Standard des Musters prüfen und vorhandene Bausteine nutzen ([docs/qualitaet.md](../../../docs/qualitaet.md)): `DataTable`, `PageSkeleton`, `buildTableReport`, `EmptyState`, `Notice`.

- **Laden:** Seitenwechsel über `loading.tsx` mit `PageSkeleton` in der Form der Seite. Teilbereiche: Skelett nur, wenn die endgültige Form bekannt ist, sonst ehrlicher Fortschritt im betroffenen Bereich. Vorhandene Inhalte bei Aktualisierung stehen lassen. Bildgrößen fest, damit nichts springt.
- **Leer:** erklärt, warum leer, und wie es sich füllt. Keine Schaltfläche anbieten, die in diesem Zustand nichts sinnvoll tut.
- **Fehler:** am Ort des Problems, konkret, mit Weg zurück ("Erneut versuchen"). Eingaben bleiben erhalten.
- **Offline/ausstehend (PWA):** Was in der Outbox wartet, ist als "wartet" sichtbar, nicht als erledigt. Erfolg erst nach Bestätigung des Servers melden.
- **Doppelklick:** während einer laufenden Aktion sperren; der Server muss trotzdem idempotent sein.
- **Formulare:** Beschriftung bleibt sichtbar, passender `inputMode`/`autoComplete`, Prüfung bei Absenden oder Verlassen des Feldes (nicht bei jedem Tastendruck). Korrigierte Eingabe verliert die Fehlermarkierung sofort. Fehlertext per `aria-describedby` am Feld, `aria-invalid` setzen.
- **Navigation:** Zurück macht Navigation rückgängig, keine Ereignisse. Nach einem abgeschlossenen Vorgang (z. B. Meldung gesendet) führt Zurück nicht wieder ins ausgefüllte Formular. Android-Zurück aus der Startseite verlässt die App, zeigt nie wieder die Anmeldung.
- **Bewegung:** häufige Vorgänge ohne Animation; Rückmeldung auf Druck unter 150 ms; sonst unter 300 ms mit ease-out; `prefers-reduced-motion` beachten.

## 4. Abnahme: Checkliste

Jeder Punkt braucht eine beobachtbare Prüfung in der gerenderten Seite, nicht im Code:

1. **Nächste Aktion:** Findet eine Person ohne Erklärung die Hauptaktion im ersten Bildschirm?
2. **Sprache und Status:** Beschreiben Beschriftungen die echte Aufgabe in einfachem Deutsch? Ist der Status ohne Farbe lesbar?
3. **Erholung:** Laden, leer, Fehler, Erfolg und offline erreichbar und verständlich?
4. **Klein und Tastatur:** Passt es auf 390/412 px Breite, mit 200 % Schrift, mit eingeblendeter Bildschirmtastatur? Tab-Reihenfolge und sichtbarer Fokus? Touch-Ziele mindestens 48 px, Hauptaktionen 56 px.
5. **Passt zum Produkt:** gleiche Abstände, Radien, Schriftgrößen und Begriffe wie eine benachbarte Route?
6. **Ehrliche Übergabe:** Route, Viewport, geprüfte Zustände, Ergebnis, offene Punkte genannt?

Code lesen ist keine Sichtprüfung. Keine Punktzahlen vergeben.

## 5. Rendern und Kritik

- `pnpm dev` starten und die Seite mit Playwright (Skill `webapp-testing`) oder Chrome DevTools MCP aufnehmen: **412×915** (Pixel 7, wie das E2E-Projekt `android`), **390×844** (iPhone), **1280×800** (Büro). Erst aufnehmen, wenn Schriften und Bilder geladen sind. Leere, halbgeladene oder falsche Aufnahmen verwerfen.
- Zustände gezielt herstellen (leere Seed-Daten, Netzwerk offline, Server-Fehler), nicht nur den Erfolgsfall.
- **Kritik im getrennten Kontext:** einen frischen Subagenten starten. Er bekommt Vertrag, Aufnahmen, Ausgabe von `count-finish.mjs`, den Musterabgleich mit der Prüffrage aus docs/qualitaet.md (Abschnitt 4) und die Liste schon behobener Punkte. Er prüft in dieser Reihenfolge und nennt **genau einen** Befund (oder "nichts Wesentliches"): Aufgabe sichtbar → Zustände → Vertrag eingehalten → Struktur → Feinheiten (Ausrichtung, Abschneiden bei 390 px, Kontrast, Fokus). Befund mit Ort, Beleg und kleinster Korrektur. Keine Wertung, kein Lob.
- Diesen einen Punkt beheben, neu aufnehmen, nächste Runde. Schluss nach drei Runden oder bei "nichts Wesentliches". Die beste Fassung behalten, nicht zwingend die letzte.
- Wer den Code geschrieben hat, bewertet nicht die eigene Aufnahme.
- Aufnahmen nicht committen; sie enthalten nur Seed-Daten, trotzdem im Scratchpad bzw. `test-results/` lassen.

## 6. Zählskript

```bash
node .claude/skills/ui-feinschliff/scripts/count-finish.mjs --radius 8,12,9999 apps/web/src/app/baustellen/page.tsx
```

Prüft nur Quelltext, ohne Netz und ohne Abhängigkeiten: tote Bedienelemente (`href="#"`, leere `onClick`), fehlende Lade-/Leer-/Fehlerzustände bei Datenabruf, Emojis in Bedienelementen, Verläufe/Glas/Glitzer, mehrere Beschriftungen für dieselbe Absicht (deutsch und englisch), Radien außerhalb der Skala, Zahl der Akzentfarben. `info` ist ein Hinweis, `warning` und `error` werden behoben oder im Vertrag begründet. Tailwind-Palettenklassen (`bg-sky-800`) zählt es als "raw colour": seit den Design-Tokens (docs/design.md) nicht mehr erlaubt, Tokens nutzen.

## Optional: UIZZE-Referenzen

UIZZE bietet eine Sammlung echter App-Screens als Vergleich. **Nur auf ausdrücklichen Wunsch** nutzen, weil es ein externer Dienst ist:

- Freie Suche im Browser auf uizze.com; der kostenpflichtige MCP-Zugang (`find_ui_references`, `find_ui_materials`) braucht Konto und Token und ist laut AGENTS.md vorher abzustimmen.
- In Suchanfragen nie Kunden-, Personen- oder Betriebsdaten, nur allgemeine Begriffe ("photo upload form mobile").
- Referenzen dienen dem Vergleich von Struktur und Ablauf. Keine Screens, Marken, Texte oder Grafiken übernehmen; Scraping und Massen-Download sind laut Nutzungsbedingungen verboten.
