# Qualitätsstandard

Gilt für jede Aufgabe, auch wenn sie nichts davon erwähnt. Aufgaben sagen, **was** gebraucht wird; **wie gut** es sein muss, ergibt sich aus dem Muster. Projektregeln aus [AGENTS.md](../AGENTS.md) und [design.md](design.md) gehen vor.

## 1. Muster statt Einzelwünsche

Für jedes Element, das du baust oder anfasst:

1. **Muster bestimmen:** Datentabelle, Liste/Karten, Detailseite, Formular, mehrstufiger Ablauf, Suche/Filter, Bericht/Druck/PDF/Export, Dialog/Bestätigung, Benachrichtigung, Erfassung ohne Netz/Sync-Zustand, Übersicht/Kennzahlen, Datei-Upload, Einstellungen, Rechte/Freigaben, Verlauf/Protokoll.
2. **Standard des Musters abrufen:** was etablierte Design-Systeme für Geschäftsanwendungen für dieses Muster als selbstverständlich beschreiben, vor allem IBM Carbon, SAP Fiori, Microsoft Fluent 2, Atlassian Design System und Shopify Polaris; für Formulare und einfache Sprache das GOV.UK Design System. Querschnitt: WCAG 2.2 AA und die Usability-Heuristiken nach Nielsen.
3. **Mit den Projektregeln abgleichen:** Datenschutz, keine Auswertungen pro Person, Baustelle mit Handschuhen und Sonne, eine Akzentfarbe. Was dort verboten ist, entfällt.
4. **Umfang abwägen:** Grundumfang des Musters gleich mitbauen, wenn es mit vertretbarem Aufwand geht (Faustregel: unter einer Stunde). Größeres als Vorschlag in den PR. Lücken außerhalb der eigenen Änderung als Issue (Label `qualitaet`), nicht nebenbei bauen.
5. **Musterabgleich im PR-Text** (Pflicht):

```markdown
### Musterabgleich
| Element | Muster | Umgesetzt | Bewusst weggelassen (Grund) | Vorschlag für später |
```

Beispiele zur Erklärung, keine abschließende Liste: Eine Datentabelle sortiert jede Spalte, unterscheidet Zeilen, zeigt Anzahl, Filter und einen Leer- und Ladezustand. Ein PDF hat einen Kopf mit Stand, „Seite X von Y“ unten rechts und den Tabellenkopf auf jeder Seite. Wer Daten lädt, zeigt ein Skelett in der Form des Ergebnisses.

## 2. Erst suchen, dann bauen

1. **Im Repo** (`codegraph_explore`): Gibt es schon einen Baustein (Abschnitt 3) oder eine Funktion? Erweitern statt eine zweite bauen.
2. **Installierte Bibliotheken:** Base UI (`@base-ui/react`), `lucide-react`, `pdf-lib`, `zod`, `dexie`. Typen in `node_modules` nachsehen.
3. **Bewährte Bausteine von außen:** shadcn/ui-Registry in der Base-UI-Variante als Vorlage (`apps/web/components.json`, danach auf Tokens aus design.md umstellen, [ADR 0030](adr/0030-base-ui-und-shadcn.md)), übliche Bibliotheken für das Muster.
4. **Selbst bauen** nur, wenn 1 bis 3 nicht passen.

Abwägung in drei Zeilen im PR: Was spart die fertige Lösung, was kostet sie (Bundle, Wartung, Lizenz, Verträglichkeit mit Server Components und CSP, Datenfluss nach außen)? Bedienmuster mit Tastatur- und Screenreader-Logik (Dialog, Menü, Auswahlliste, Combobox) nie selbst bauen, immer Base UI über Unterpfade (Strukturtest `ui-libraries.test.ts`); Datum über natives `<input type="date">` ([ADR 0030](adr/0030-base-ui-und-shadcn.md)). Lizenzen MIT, Apache oder BSD, nie GPL oder AGPL. Neue Dienste mit Kosten oder Datenfluss nach außen: vorher fragen.

## 3. Bausteine

Je Muster ein Baustein, der den Standard schon enthält. Seiten nutzen ihn und bekommen das Verhalten mit. Kommt ein Muster ohne Baustein zum zweiten Mal vor: Baustein anlegen statt zweimal von Hand.

| Muster | Baustein | bringt mit | Absicherung |
|---|---|---|---|
| Datentabelle | `components/data-table.tsx` (`DataTable`, `SortTh`, `Th`, `RowTh`, `Td`) + `lib/table-sort.ts` (`readSort`, `sortLink`) | sortierbare Köpfe mit Richtung, Sortierung in der URL (Server sortiert, Zurück-Taste geht), Zeilen abwechselnd hinterlegt, Hervorhebung beim Überfahren, Zeilenkopf (`RowTh`) für die benennende Spalte ohne Umbruch; am Handy bleibt die Kartenliste der Seite | `components/data-table.test.ts`: keine eigenen `<table>`, `Th` nur mit Grund (`unsortable="…"`, vom Typ erzwungen) |
| Laden | `components/skeleton.tsx` (`PageSkeleton`, `Skeleton`) in `loading.tsx` je Route | gleicher Rahmen, Titel und Zurück-Weg wie die fertige Seite; Form `list`, `table`, `form`, `detail`; ohne Pulsieren bei „weniger Bewegung“ | `app/loading.test.ts`: jede Seite mit App-Rahmen hat `loading.tsx`; Seiten ohne Rahmen unter einem Skelett haben ein eigenes ohne Rahmen |
| Bericht/PDF | `server/report-pdf.ts` (`buildTableReport`, `loadReportFonts`, `reportFileName`) | A4 quer, Titel und Stand, Tabellenkopf auf jeder Seite, Zeilenstreifen, Fuß mit Hinweis links und „Seite X von Y“ rechts, eingebettete Schrift, Metadaten, Dateiname mit Datum; optional Absätze vor und nach der Tabelle, Bilder in Zellen, Linien zum Ausfüllen auf Papier | `server/report-pdf.test.ts`: Aufbau je Seite; PDFs nur über diesen Baustein |
| Formatierter Text | `components/formatted-textarea.tsx` (`FormattedTextarea`) zum Schreiben, `components/formatted-text.tsx` (`FormattedText`) zum Anzeigen, `markdownToText` für Auszüge | Knöpfe mit Text (Base UI Toolbar), Strg+B/Strg+I, Liste geht mit Enter weiter, Vorschau, Rückgängig; gespeichert als Markdown, kein HTML, keine fremden Bilder, Internetadressen werden Links | `components/formatted-text.test.ts`, `lib/markdown-edit.test.ts` |
| Liste mit Detail | `components/list-detail.tsx` (`ContainerQuery`, `ListDetail`, `hiddenBesideDetail`) | ab 800 px Platz nebeneinander, darunter eigener Bildschirm mit Zurück-Link, Auswahl in der Adresse, Hinweis ohne Auswahl | E2E `ansichten.spec.ts`, `meldungen.spec.ts` |
| Formularfeld | `components/form.tsx` (`Field`, `inputClass`, `compactInputClass`, `checkboxClass`), `components/keep-input.ts`, `Button` mit `busy` | einheitliche Höhe, Rahmen und Fokus, Eingaben bleiben nach Fehlern, Fokus bleibt beim Senden auf dem Knopf | `components/form.test.ts`, `components/keep-input.test.ts` |
| Bild wählen | `components/photo-field.tsx` (`PhotoField`) | Live-Kamera, Galerie/Datei, Vorschau, ersetzen, entfernen, verständliche Fehler, neu erzeugt ohne EXIF | E2E `meldungen.spec.ts`, `aushang-bilder.spec.ts` |
| Leer | `EmptyState` (`components/ui.tsx`) | warum leer, wie es sich füllt, höchstens eine Aktion | Zählskript `ui-feinschliff` |
| Hinweis, Fehler, Erfolg | `Notice` (`components/ui.tsx`) | Icon und Text, nie nur Farbe | Zählskript `ui-feinschliff` |
| Seitenrahmen | `Page` (`components/page.tsx`), `NoAccess` | Navigation je Gerät, Zurück-Weg mit Ziel im Text | `app/navigation.test.ts` |
| Fehlerseite | `app/error.tsx`, `app/not-found.tsx` | deutsche Meldung, Weg zur Startseite | |
| Rückfrage, Auswahl, Aktionen | `ConfirmDialog`, `DialogSheet` (`components/dialog-sheet.tsx`), `ActionMenu` | Bottom-Sheet am Handy, Dialog bzw. Menü ab Tablet | `ui-libraries.test.ts` (nur Base UI) |
| Filter und Suche ohne Knopf, Sortierung | `FilterForm`, `SortSelect` | Auswahl wirkt sofort, Text nach 300 ms; Sortierung in Worten („Nr.: größte zuerst“, „Ort: A bis Z“), keine Pfeile | |
| Datei herunterladen | `<a download>`, `downloadFile` (`lib/download.ts`) | in der iPhone-App über das Teilen-Menü (`DownloadHandler`) | |
| Filter, Status, Zeilen-Icon | `FilterTabs`, `StatusChip`, `IconTile` | siehe [design.md](design.md#gemeinsame-bausteine) | |

Noch ohne Baustein (beim nächsten Vorkommen anlegen): Fehler am Feld mit Fokus auf den ersten Fehler als gemeinsamer Baustein, CSV-Export.

## 4. Schwaches Netz und offline

Die Baustelle arbeitet mit wechselndem Netz. Bei jeder Änderung an Erfassung, Uploads oder Client-Code prüfen: Liegt der Eintrag zuerst auf dem Handy (Outbox, UUID vom Gerät)? Sieht die Person, ob er angekommen ist? Kommt neuer schwerer Code nur in die Route, die ihn braucht? Leitplanken und der Abgleich mit verbreiteten Empfehlungen (Workbox, Presigned Upload, Konflikte, iPhone-Speicher): [offline-und-dateien.md](offline-und-dateien.md). Was dort „bewusst anders“ ist, nicht nachbauen.

## 5. Unabhängige Prüfung

UI-Änderungen nimmt der Skill `ui-feinschliff` ab. Die Kritik im getrennten Kontext bekommt zusätzlich diese Frage:

```text
Du prüfst für einen anspruchsvollen Geschäftskunden. Bestimme für jedes sichtbare Element das Muster
und vergleiche mit dem Standard aus Carbon, Fiori, Fluent 2, Polaris und WCAG 2.2 AA. Nenne die eine
wichtigste Lücke, die eine erfahrene Büronutzerin sofort bemerken würde, mit Ort und kleinster
Korrektur. Projektregeln aus AGENTS.md gehen vor. Kein Lob, keine Punktzahl.
```
