# Design-System

Verbindlich für alle Oberflächen. Was jedes Muster (Tabelle, Formular, PDF, Laden …) können muss und welche Bausteine es dafür gibt: [qualitaet.md](qualitaet.md). Abnahme mit Skill `ui-feinschliff`. Ziel: ruhig, klar, eigenständig; Baustelle (Android, Handschuhe, Sonne), Büro (Rechner, viel Information), Geschäftsführung (iPhone).

## Tokens

CSS-Variablen in `apps/web/src/app/globals.css`, als Tailwind-Klassen über `@theme inline` (`bg-surface`, `text-muted`, `bg-accent`, …). Dunkel folgt dem System, `data-theme="light|dark"` an `<html>` überschreibt (Wahl unter „Mein Konto“, Cookie `theme` pro Gerät, `lib/theme.ts`; Root-Layout setzt Attribut und Statusleistenfarbe serverseitig, kein Aufblitzen). `bg` steht zusätzlich in `lib/theme.ts`, die Flächen in `lib/brand-accent.ts` (beides geprüft) und beide in `public/offline.html`: bei Änderungen mitziehen und `VERSION` in `sw.js` erhöhen. Keine Tailwind-Palettenklassen (`sky-800`, `neutral-200`) mehr in neuem Code.

| Token | Hell | Dunkel | Einsatz |
|---|---|---|---|
| `bg` | `#faf8f4` | `#171514` | Seite (Kalkweiß) |
| `surface` | `#ffffff` | `#252220` | Fläche, Karte, Eingabe |
| `sidebar` | `#f6f1e8` | `#1d1a18` | Seitenleiste |
| `surface-2` | `#f1ebe1` | `#322d2a` | Tabellenkopf, Hover, ruhige Fläche |
| `line` | `#e4ded5` | `#403a36` | Trenner und Kartenrand (dekorativ) |
| `line-strong` | `#887c73` | `#8f8176` | Rand von Eingaben und Zweit-Knöpfen (≥ 3:1) |
| `fg` / `muted` | `#302823` / `#6b6058` | `#f6f0eb` / `#c7bcb3` | Text / Nebentext |
| `accent` / `on-accent` | `#a13e25` / `#ffffff` | `#ffaa85` / `#301c14` | **einzige** Akzentfarbe (Oxidrot): Hauptaktion, Links, Auswahl, Fokus, Fortschritt. Je Betrieb ersetzbar, siehe unten |
| `accent-subtle` | `#f7e2d7` | `#4b3026` | aktive Zeile, aktiver Bereich |
| `success`, `state-ok` / `-subtle` | `#17633d` / `#def3e5` | `#8fe0aa` / `#193c2c` | grün: aktiv, erledigt, gespeichert |
| `warning`, `state-wait` / `-subtle` | `#8a4a08` / `#fff0d6` | `#ffc575` / `#493721` | gelb: offen, wartet, bald fällig |
| `danger`, `state-locked` / `-subtle` | `#ae2f3a` / `#ffe9eb` | `#ff9696` / `#4e2929` | rot: Fehler, überfällig, gesperrt, Löschen |
| `info` / `-subtle` | `#2f5bab` / `#e9efff` | `#adcbff` / `#263855` | blau: in Bearbeitung, eingereicht, neutraler Hinweis |
| `avatar-1` bis `-3` / `-subtle` | siehe `globals.css` | siehe `globals.css` | Initialen-Avatar, Farbe ohne Bedeutung |

- **Status und Marke sind getrennt:** Statusfarben ändern sich nie mit der Farbe des Betriebs. „Aktiv“ ist überall grün mit Punkt und Text (`StatusChip tone="ok"` ohne `icon`). Hinweise (`Notice`) sind blau, damit sie neben Oxidrot nicht wie Fehler wirken.
- **Kontraste** prüft `src/lib/design-tokens.test.ts` für beide Darstellungen (Text 4,5:1, Ränder von Eingaben 3:1).
- **Schrift:** Atkinson Hyperlegible Next (`next/font/google`, beim Bauen selbst gehostet). Größen 14 / 16 / **18 (Grundschrift)** / 20 / 24 / 30 / 36 px. Seitenüberschrift 30 px, ab Desktop 36 px (setzt `Page`). Fließtext am Handy nie unter 16 px, 14 px nur für Beiwerk am Rechner, 12 px nur für die Beschriftung der Bottom-Navigation. Gewichte 400 / 600 / 700. Zahlen in Tabellen `tabular-nums`.
- **Abstände:** 8-px-Raster: 8 / 16 / 24 / 32 / 48. Zwischenwerte 4 und 12 nur innerhalb eines Elements (Icon zu Text, Zeile zu Zeile).
- **Radien:** 8 px (Zeile, kleines Element), 12 px (`rounded-xl`: Knopf, Karte, Hinweis, Sheet oben), voll (Avatar, Zähler, Status-Plakette). 16 px (`rounded-2xl`) nur für die Karten und Flächen der Team-Ansicht. Keine anderen.
- **Karten:** `rounded-xl border border-line bg-surface shadow-card`. Rand 1 px, `border-2` nur für die gewählte Auswahl.
- **Schatten sparsam:** `shadow-card` (1 px, kaum sichtbar, im Dunkeln keiner) nur für Karten direkt auf `bg`, nie für Zeilen oder Karten in Karten. `shadow-float` nur für schwebende Ebenen (Sheet, Dialog, Menü).
- **Icons:** `lucide-react`, 20 px in Listen, 24 px in Navigation, Strich 2. Immer mit Text, außer Schließen/Zurück mit `aria-label`.
- **Touch:** Hauptaktionen 56 px (`min-h-14`), sonst mindestens 48 x 48 px, auch in dichten Büro-Listen (`size="compact"` am `Button`, `ActionMenu` mit `iconOnly`). Links im Fließtext sind ausgenommen (WCAG 2.5.8).
- **Bewegung:** Sheet 240 ms, Dialog 160 ms, `cubic-bezier(0.2, 0, 0, 1)`. Navigation ohne Animation. `prefers-reduced-motion` schaltet ab.

## Gemeinsame Bausteine

| Baustein | Einsatz |
|---|---|
| `FilterTabs` (`components/filter-tabs.tsx`) | Statusnavigation über einer Liste. Links, aktiver Eintrag mit `aria-current="page"`, Anzahl optional (weglassen, solange unbekannt) |
| `StatusChip` (`components/status-chip.tsx`) | Status-Plakette, immer Icon (ohne Angabe ein Punkt) und Text. Töne `ok`, `wait`, `danger`, `info`, `neutral` |
| `IconTile` (`components/icon-tile.tsx`) | Icon auf getönter Fläche (48 px) am Zeilenanfang. Dekorativ (`aria-hidden`), die Bedeutung steht als Text daneben. Töne `accent`, `danger`, `warning`, `success`, `neutral` |

Weitere Bausteine je Muster: [qualitaet.md](qualitaet.md).

## Layout-Stufen

Desktop beginnt bei 1024 px (`--breakpoint-xl: 64rem` in `globals.css`), alle `xl:`-Klassen schalten dort gemeinsam um.

| | Handy (< 768 px) | Tablet (768 bis 1023 px) | Desktop (≥ 1024 px) |
|---|---|---|---|
| Navigation | Bottom-Navigation (4 + „Mehr“), keine obere Leiste | wie Handy | Sidebar, einklappbar |
| Liste mit Detail | Liste, Tipp öffnet Route | ab 800 px Container: Liste + Detail | ab 800 px Container: Liste + Detail (bei 1024 px nur mit eingeklappter Sidebar) |
| Aktionen | Bottom-Sheet | Menü | Menü, Rechtsklick, Tastenkürzel |
| Bestätigen | Bottom-Sheet | Dialog | Dialog |

Umgesetzt (Stand Dezember 2026):

| Muster | Baustein | Handy | Tablet (ab `md`) | Desktop (ab `xl`) |
|---|---|---|---|---|
| Tabelle | `DataTable` | Karten | Karten | Tabelle |
| Baustellenliste | `app/baustellen/site-list.tsx`, `SortSelect`, `RememberList` | eine Liste mit Trennlinien, Sortierauswahl | ab 640 px Platz zwei Bereiche je Eintrag | ab 920 px Platz (Fenster ca. 1280 px) Tabelle mit festem Kopf, darunter Liste (auch bei 1024 px) |
| Liste mit Detail (Meldungen im Büro, Rechte je Person) | `ListDetail` (`components/list-detail.tsx`) | Liste, Tipp öffnet das Detail als eigenen Bildschirm mit Zurück-Link | ab 800 px Containerbreite Liste neben Detail, Auswahl in der Adresse (`?m=`, `?person=`) | gleiche Regel: bei 1024 px neben der Sidebar eine Spalte. Meldungen dazu umschaltbare Tafel |
| Personen mit Zustand und Aktionen (Team) | `app/team/list-layout.ts`, `MemberRow` | Karte, Bereiche untereinander | ab 640 px Platz Karte mit zwei Bereichen, ab 960 px Zeile mit Spalten | Zeile mit Spalten |
| Karten mit eigenen Aktionen | `ContainerQuery` + `cardGrid` | eine Spalte | ab 800 px Platz zwei Spalten | ab 800 px Platz zwei Spalten |
| Aktionen zu einem Eintrag | `ActionMenu` (`components/action-menu.tsx`) | Bottom-Sheet | Menü | Menü |
| Rückfrage, Auswahl | `DialogSheet`, `ConfirmDialog` (`components/dialog-sheet.tsx`) | Bottom-Sheet | Dialog | Dialog |

„Neue Meldung“ (`/meldungen`) ist ab 800 px Containerbreite zweispaltig: Formular (höchstens 640 px) und „Meine Meldungen“. Darunter eine Spalte, ebenfalls höchstens 640 px, mit Sprunglink zur Liste.

Die Teamliste ist in allen Stufen dasselbe DOM (eine Liste, nur CSS-Grid wechselt), damit Eingaben und offene Einladungen beim Drehen bleiben und Screenreader nichts doppelt lesen. Ihre Stufen sind Container-Tokens (`@tablet:` 640 px, `@desktop:` 960 px in `globals.css`), die Seite nutzt `wide="full"` (ganzer Platz, Rand 16/24 px, Hauptaktion über `action` neben der Überschrift).

Seiten mit Tabelle, Raster oder Liste mit Detail setzen `wide` am `Page` (Rand am Rechner 24 px bei 1024 px, 40 px ab 1280 px). Bei 1024 px bleiben neben der Sidebar rund 740 px für den Inhalt: Tabellen dort auf wenige, kurze Spalten auslegen; passt es nicht, scrollt nur die Tabelle, nie die Seite. `ListDetail` wählt nie selbst einen Eintrag: Neue Meldungen würden sonst die Ansicht wechseln, während jemand eine Antwort schreibt. Filter bleiben beim Wechsel zwischen Reitern, Liste, Tafel und Detail; Aushänge zeigen ihren Text schon in der Karte und bekommen deshalb ein Raster. Nur `md:` und `xl:` für Seitenstufen, kein `lg:` (Strukturtest `layout-stufen.test.ts`); E2E: `ansichten.spec.ts` prüft Handy, Tablet hoch, Tablet quer und Desktop. Die Meldungen haben zusätzlich eine umschaltbare Tafel (Kanban, nur ab `xl:`, Statuswechsel per Knopf, kein Ziehen wegen WCAG 2.5.7); unter `xl` gilt immer die Liste.

Komponenten reagieren per Container-Query (`@container`), nicht per Bildschirmbreite. Keine Weichen nach User-Agent für das Layout. Feste Leisten halten Abstand mit `env(safe-area-inset-*)`.

### Navigation

Genau eine Hauptnavigation je Breite, Bereiche aus `server/nav.ts` (nur berechtigte und eingeschaltete), Icon und Kurztext je Bereich in `META` (`components/app-shell.tsx`). Neue Bereiche brauchen dort einen Eintrag, sonst erscheinen sie mit Punkte-Icon.

- **Unter 1024 px:** Bottom-Navigation mit Heute, Baustellen, Meldungen, Aushänge und „Mehr“. Unter „Mehr“ stehen alle weiteren Bereiche der Person (Führerscheinkontrolle, Unterweisungen, Verwaltung, Suche, Hilfe, Konto, Gerät). Abmelden steht am Ende von „Mein Konto“, nicht in „Mehr“ (Fehlgriff mit dem Daumen). Keine obere Leiste, keine Menü-Schublade: Seiten beginnen mit der Überschrift (16 px Rand, oben 16 px plus Safe Area). Der Inhalt hält unten Abstand zur Leiste (Höhe plus Safe Area). Beschriftungen werden nicht abgeschnitten.
- **Ab 1024 px:** Sidebar mit Wortmarke, 232 px, eingeklappt 104 px (Cookie `sidebar`). Gruppe „Betrieb“ (Heute, Baustellen, Meldungen mit Zahl der offenen, Aushänge, Führerscheinkontrolle, Unterweisungen), Gruppe „Verwaltung“ (Team, WinWorker-Importe, Protokoll, Rechte, Erscheinungsbild), darunter Hilfe, unten das Benutzerprofil mit Mein Konto, Dieses Gerät und Abmelden. Bei wenig Höhe scrollen nur die Bereiche, das Profil bleibt sichtbar.
- **Kopfzeile ab 1024 px:** Abschnitt und Bereich („Verwaltung › Team“), Suche und Hilfe. Sie scrollt mit, damit feste Tabellenköpfe oben anliegen. Hauptaktion der Seite immer rechts neben der Überschrift (`action` am `Page`), am Handy darunter in voller Breite.
- Der Zurück-Link nach „Heute“ entfällt auf jeder Breite, Unterseiten behalten ihren Zurück-Link.
- Tastatur: Strg+K (Mac: Cmd+K) oder „/“ öffnet überall die Suche `/suche` (auf der Suchseite: Feld fokussieren).

### Heute (Startseite)

Reihenfolge: Datum, Hauptaktion „Meldung erfassen“ (am Handy volle Breite direkt darunter), Installationshinweis, Hinweis auf Benachrichtigungen (`PushPrompt`: beim ersten Öffnen Dialog, danach Karte), heutige Baustellen, dann die Bereiche mit Aufgaben (`TodayList`, Daten aus `server/today.ts`). Keine Begrüßung, keine Liste aller Bereiche: dafür ist die Navigation da.

- Handy: alles untereinander. Tablet: Meldungen über die ganze Breite, darunter Führerscheinkontrolle und Aushänge nebeneinander. Desktop: Meldungen neben Führerscheinkontrolle, Aushänge darunter. Fehlt ein Bereich, füllen die übrigen die Lücke.
- Vorschau: höchstens drei echte Einträge. Meldungen nur mit Art und Baustelle, nie mit Text oder Namen; Aushänge mit Titel, angeheftete mit Nadel und dem Wort „Angeheftet“. Die Überschrift öffnet die Übersicht, der Eintrag die Meldung.
- **Zahlen der Führerscheinkontrolle:** „x Fahrer mit Handlungsbedarf“ nennt dieselbe Zahl wie der Filter „Handlungsbedarf“ der Fahrerliste, eingereichte Kontrollen zählen dort mit (`modules/license-check/today.ts`). „x Führerscheine prüfen“ steht getrennt daneben und ist darin schon enthalten. Die Zahlen nie addieren. Gibt es nur Kontrollen zum Prüfen, entfällt die zweite Zeile.

### Hinweis bei ausstehendem Versand

`PwaClient` zeigt oben auf jeder Seite „1 Meldung wartet“, solange eigene Einträge auf dem Handy liegen, dazu „Noch nicht im Büro angekommen“. Grün („angekommen“) erst nach Bestätigung des Servers. Der Hinweis setzt seine Höhe als `--bar-height` an `<html>`, die Seitenleiste beginnt darunter.

## Erscheinungsbild des Betriebs ([ADR 0034](adr/0034-erscheinungsbild.md))

Ohne eigene Angaben sieht alles nach MalerHub aus. Bausteine `SidebarBrand` und `BrandHeader` (`components/brand-mark.tsx`).

| Ort | Mit Logo | Nur Symbol | Nur Name |
|---|---|---|---|
| Seitenleiste offen | Logo | Symbol und Kurzname | Kurzname |
| Seitenleiste eingeklappt | Symbol, sonst Initialen | Symbol | Initialen |
| Anmeldung, Einladung | Logo, darunter Anzeigename | Symbol, darunter Anzeigename | Anzeigename |
| PDF, erste Seite | Logo links, Name und Kontaktdaten rechts, Linie | Name und Kontaktdaten | Name |

Logos sind Rasterbilder und liegen im Dunkeln auf heller Fläche (`bg-logo`).

**Akzentfarbe je Betrieb** (`lib/brand-accent.ts`, `AccentStyle`): Der Admin wählt eine Farbe, daraus entsteht je Darstellung ein lesbarer Akzent (hell abgedunkelt, dunkel aufgehellt, bis 4,5:1 auf allen Flächen erreicht ist). Ersetzt werden nur `accent`, `accent-hover`, `on-accent` und `accent-subtle`. Neue Flächen, auf denen Akzent als Text steht, in `ACCENT_SURFACES` ergänzen. Eine Darstellung unabhängig von der Seite zeigen `.theme-light` und `.theme-dark` (Farbvorschau).

## Regeln gegen den Einheitslook

1. Keine Verläufe, kein Glas-Effekt, keine Emojis. Schatten nur wie oben unter „Schatten sparsam“.
2. Eine Akzentfarbe. Status nie nur über Farbe (immer Text oder Icon mit Text).
3. Keine Kachel-Startseite: keine Reihe gleich großer Kacheln, keine Kennzahlen ohne Aufgabe, keine Diagramme. Start („Heute“) zeigt je Bereich eine Karte mit echten Einträgen, die direkt zur Aufgabe führen. Bereiche ohne Recht oder ohne Inhalt für die Person fehlen, statt eine 0 zu zeigen. Alles leer: `EmptyState`.
4. Leer: warum leer, wie es sich füllt, höchstens eine Aktion (`EmptyState`).
5. Gleiche Absicht, gleiches Wort: Speichern, Senden, Löschen, Abbrechen. Felder ohne Pflicht heißen „(optional)“, nicht „(freiwillig)“.

## Bilder

Master-Dateien in `apps/web/assets/brand/`, daraus `pnpm --filter @malerhub/web assets:icons` (Icons 192/512, maskable 192/512, Badge 96, Apple 180, Favicon). Fehlt ein Master, dient `public/icons/icon.svg` als Vorlage.

| Datei | Format |
|---|---|
| `icon-master.png` | 1024 × 1024, deckend, Motiv ca. 60 % |
| `icon-maskable-master.png` | 1024 × 1024, vollflächig, Motiv im mittleren 70-%-Kreis |
| `icon-monochrome-master.png` | 1024 × 1024, schwarze Form auf transparent |
| `empty-first-use.png` | 1600 × 1200, transparent |
| `onboarding-install.png` | 1200 × 1500, transparent |

Stil für Bildgeneratoren: ruhige, flache Illustration, keine Verläufe, kein Text, keine Personen, Palette `#FAF9F7`, `#0B5C7A`, `#094A63`, `#5C574F`, `#E2DED7`, ein Hauch Ocker `#C8902E`.

### Wo welches Bild eingesetzt ist

| Bild | Einsatz |
|---|---|
| `icon-master.png` | `public/icons/icon-192.png`, `icon-512.png`, `public/favicon.ico`, `public/icons/apple-180.png` (per `assets:icons`) |
| `icon-maskable-master.png` | `public/icons/icon-maskable-192.png`, `icon-maskable-512.png` |
| `icon-monochrome-master.png` | `public/icons/badge-96.png` (Android-Statusleiste, nur die Form zählt) |
| `empty-first-use.png` | leerer Start „Heute“ (`today-list.tsx`) über die Prop `illustration` von `EmptyState`. Nur bei erster Nutzung, nicht in Listen. WebP 800 und 1600 px breit |
| `onboarding-install.png` | Kopfbild der Installationshilfe auf `/geraet` (`install-guide.tsx`), auf dem Handy 240 px hoch. WebP 600 und 1200 px breit |

Die Illustrationen sind rein dekorativ (`alt=""`) und kommen nur über `components/illustration.tsx` ins Bild (feste Breite und Höhe, eigener Loader auf die vorbereiteten WebP-Dateien). Die WebP-Dateien entstehen aus den Mastern mit `pnpm --filter @malerhub/web assets:illustrations`. Die Schrittbilder der Installationshilfe bleiben Inline-SVG (`install-guide-art.tsx`). Strukturtest `src/lib/brand-assets.test.ts` prüft Existenz, Maße und Transparenz.

### Erzeugung und Nachbearbeitung

Erzeugt mit dem Skill `codex-imagegen` (Codex CLI, eingebautes ImageGen), je Bild ein Lauf, Laufordner `output/imagegen/<datei>/` (nicht im Repo). An jeden Prompt außer dem Monochrom-Bild hing dieser Stil-Block:

> Style: calm, editorial flat illustration with subtle paper grain, no gradients, no glow, no glassmorphism, no 3D render, no text, no letters, no logos. Strict palette: warm off-white #FAF9F7, petrol blue #0B5C7A, deep petrol #094A63, warm gray #5C574F, light warm gray #E2DED7, one small touch of ochre #C8902E. Clean geometric shapes, confident line weight, generous negative space.

Prompts (Motiv, ohne den Stil-Block):

1. `icon-master`: App icon for a craft-business work app used by painters and decorators. A single bold, simple symbol: a flat paint roller seen from the side whose roller leaves one wide horizontal stroke that turns into a check mark at its end. Symbol in off-white #FAF9F7 on a solid petrol #0B5C7A square background, symbol centered and filling about 60% of the canvas. Pixel-perfect, readable at 48 px, no fine details, no shadows, no border, no rounded corners (the OS masks it). 1024x1024.
2. `icon-maskable-master` (Bild 1 als Referenz): The exact same symbol and colors as the app icon, but the symbol is smaller: it must fit entirely inside a centered circle with a diameter of 70% of the canvas. Background petrol #0B5C7A fills the full square edge to edge. 1024x1024. Beim zweiten Versuch ergänzt: kein Kreis, keine Scheibe, einheitliche Vollfläche (der erste Lauf hatte eine dunklere Kreisscheibe hinter dem Symbol).
3. `icon-monochrome-master` (Bild 1 als Referenz, ohne Stil-Block): The same roller-and-check symbol as a pure solid black silhouette (#000000) on a fully transparent background, no outlines, no inner details thinner than 6% of the canvas, centered, filling 70% of the canvas. It will be shown at 24 px in the Android status bar, so it must stay recognizable as a shape. 1024x1024, PNG with alpha. No background color.
4. `empty-first-use`: Wide illustration for an empty start screen of a work app: a freshly primed, empty wall section with a folded ladder leaning against it, a closed paint bucket and a roller resting on the bucket. Seen straight from the front, slightly from below, calm and tidy, nothing happening yet. No people, no faces, no hands. Objects occupy the lower 60% of the canvas, plenty of empty space above. Transparent background. 1600x1200. Beim zweiten Versuch präzisiert: Wand als off-white Rechteckfläche, Boden-Streifen, Leiter schräg angelehnt, Rolle quer auf dem Deckel, Rest in einheitlichem Magenta-Schlüssel `#FF00FF`.
5. `onboarding-install`: Portrait illustration: a modern smartphone lying flat on a wooden workbench next to a folded painter's cloth and a small brush. The phone screen shows only an abstract home screen grid of rounded squares in light warm gray, one square in petrol #0B5C7A highlighted with a thin ochre ring. No brand marks, no readable UI, no text, no hands, no people. Top-down view. Transparent background. 1200x1500.

ImageGen liefert andere Maße (1254 × 1254, 1448 × 1086, 1122 × 1402) und teils keine echte Transparenz. Nachbearbeitet mit sharp, nie verzerrt: Icons auf 1024 × 1024 skaliert, Hintergrund per Tonwert-Abbildung auf exakt `#0B5C7A` gebracht (Papierkorn bleibt), Monochrom auf die Form zugeschnitten, auf 70 % der Fläche zentriert und auf reines Schwarz gesetzt, `empty-first-use` über den Magenta-Schlüssel freigestellt (Saum entfernt) und auf 1600 × 1200 gebracht, `onboarding-install` an den ausgefransten Rändern beschnitten und auf 1200 × 1500 gebracht. Erneutes Erzeugen: gleiche Prompts, danach dieselben Schritte; Ergebnis ansehen, nicht nur Exit-Code prüfen.
