# Design-System

Verbindlich für alle Oberflächen. Was jedes Muster (Tabelle, Formular, PDF, Laden …) können muss und welche Bausteine es dafür gibt: [qualitaet.md](qualitaet.md). Abnahme mit Skill `ui-feinschliff`. Ziel: ruhig, klar, eigenständig; Baustelle (Android, Handschuhe, Sonne), Büro (Rechner, viel Information), Geschäftsführung (iPhone).

## Tokens

CSS-Variablen in `apps/web/src/app/globals.css`, als Tailwind-Klassen über `@theme inline` (`bg-surface`, `text-muted`, `bg-accent`, …). Dunkel folgt dem System, `data-theme="light|dark"` an `<html>` überschreibt (Wahl unter „Mein Konto“, Cookie `theme` pro Gerät, `lib/theme.ts`; Root-Layout setzt Attribut und Statusleistenfarbe serverseitig, kein Aufblitzen). Keine Tailwind-Palettenklassen (`sky-800`, `neutral-200`) mehr in neuem Code.

| Token | Hell | Dunkel | Einsatz |
|---|---|---|---|
| `bg` | `#faf9f7` | `#141312` | Seite |
| `surface` | `#ffffff` | `#1c1b19` | Fläche, Karte, Eingabe |
| `surface-2` | `#f0eeea` | `#252321` | Seitenleiste, Sheet, Hover |
| `line` | `#e2ded7` | `#34312d` | Trenner (dekorativ) |
| `line-strong` | `#8a847a` | `#6e685f` | Rand von Eingaben und Zweit-Knöpfen (≥ 3:1) |
| `fg` | `#1c1b19` | `#f2f0ec` | Text (16:1) |
| `muted` | `#5c574f` | `#a8a196` | Nebentext (≥ 6:1) |
| `accent` | `#0b5c7a` | `#5fb4d6` | **einzige** Akzentfarbe: Hauptaktion, aktiv, Fokus, Fortschritt |
| `on-accent` | `#ffffff` | `#0b1a20` | Text auf Akzent |
| `accent-subtle` | `#e3f0f5` | `#11303d` | Hinweis-Fläche, aktive Zeile |
| `danger` / `-subtle` | `#b42318` / `#fdecea` | `#f27a6e` / `#3a1a17` | Fehler, Löschen |
| `success` / `-subtle` | `#1e7a3d` / `#e7f4ec` | `#5cc98a` / `#15291d` | erledigt, gespeichert |
| `state-ok`, `state-wait`, `state-locked` / `-subtle` | `#126447`, `#814d04`, `#a52b31` / `#def4eb`, `#fff3d9`, `#fde8e8` | siehe `globals.css` | Status-Plaketten (Team: Zugang), immer mit Icon und Text |
| `avatar-1` bis `-3` / `-subtle` | siehe `globals.css` | siehe `globals.css` | Initialen-Avatar, Farbe ohne Bedeutung |
| `warning` / `-subtle` | `#8a5a00` / `#fff4db` | `#e8b04b` / `#2b2210` | wartet, Frist |

- **Schrift:** Atkinson Hyperlegible Next (`next/font/google`, beim Bauen selbst gehostet). Größen 14 / 16 / **18 (Grundschrift)** / 20 / 24 / 30 px. Gewichte 400 / 600 / 700. Zahlen in Tabellen `tabular-nums`.
- **Abstände:** 4-px-Raster: 4 / 8 / 12 / 16 / 24 / 32 / 48.
- **Radien:** 8 px (Zeile, kleines Element), 12 px (`rounded-xl`: Knopf, Karte, Hinweis, Sheet oben), voll (Avatar, Zähler, Status-Plakette). 16 px (`rounded-2xl`) nur für die Karten und Flächen der Team-Ansicht. Keine anderen.
- **Flächen statt Schatten:** Ruhende Elemente ohne Schatten. `shadow-float` nur für schwebende Ebenen (Sheet, Dialog, Menü).
- **Icons:** `lucide-react`, 20 px in Listen, 24 px in Navigation, Strich 2. Immer mit Text, außer Schließen/Zurück mit `aria-label`.
- **Touch:** Hauptaktionen 56 px (`min-h-14`), sonst mindestens 48 px. Ausnahme dichte Büro-Listen (Team): `size="compact"` am `Button` und `ActionMenu` mit `iconOnly`, 44 px.
- **Bewegung:** Sheet 240 ms, Dialog 160 ms, `cubic-bezier(0.2, 0, 0, 1)`. Navigation ohne Animation. `prefers-reduced-motion` schaltet ab.

## Layout-Stufen

| | Handy (< 768 px) | Tablet (768 bis 1279 px) | Desktop (≥ 1280 px) |
|---|---|---|---|
| Navigation | Bottom-Navigation (4 + „Mehr“), keine obere Leiste | obere Leiste mit Menü | Sidebar, einklappbar |
| Liste mit Detail | Liste, Tipp öffnet Route | quer (Container ≥ 800 px): Liste + Detail | Liste + Detail |
| Aktionen | Bottom-Sheet | Menü | Menü, Rechtsklick, Tastenkürzel |
| Bestätigen | Bottom-Sheet | Dialog | Dialog |

Umsetzung: `components/app-shell.tsx` (Bereiche aus `server/nav.ts`, Icon und Kurztext je Bereich dort in `META`). Am Handy ist die Bottom-Navigation die einzige globale Navigation: Start, die ersten drei Bereiche (lange Namen als `phoneTab` gekürzt, vorgelesen wird der volle Name) und immer „Mehr“ (Base UI Drawer, wischbar) mit „MalerHub“, Namen, den übrigen Bereichen und Abmelden. Seiten beginnen dort mit der Überschrift (16 px Rand, oben 16 px plus Safe Area). Die obere Leiste (nur Tablet, 64 px, klebend) zeigt Menü-Knopf, „MalerHub“ und den Namen; das Menü öffnet von links alle Bereiche und Abmelden. Sidebar 232 px, eingeklappt 104 px; Einklappen merkt sich das Cookie `sidebar`. In der Sidebar scrollen nur die Bereiche, „Abmelden“ bleibt sichtbar. Neue Bereiche brauchen einen Eintrag in `META`, sonst erscheinen sie mit Punkte-Icon. Der Zurück-Link nach „Start“ entfällt auf jeder Breite, Unterseiten behalten ihren Zurück-Link. Tastatur: Strg+K (Mac: Cmd+K) oder „/“ öffnet überall die Suche `/suche` (auf der Suchseite: Feld fokussieren).

Umgesetzt (Stand Dezember 2026):

| Muster | Baustein | Handy | Tablet (ab `md`) | Desktop (ab `xl`) |
|---|---|---|---|---|
| Tabelle | `DataTable` | Karten | Karten | Tabelle |
| Liste mit Detail | `ListDetail`, `ListRow` (`components/list-detail.tsx`) | Karten, Tipp öffnet Route | ab 800 px Containerbreite Auswahl und Detail, Auswahl in `?m=` | wie Tablet quer |
| Personen mit Zustand und Aktionen (Team) | `app/team/list-layout.ts`, `MemberRow` | Karte, Bereiche untereinander | ab 640 px Platz Karte mit zwei Bereichen, ab 960 px Zeile mit Spalten | Zeile mit Spalten |
| Karten mit eigenen Aktionen | `ContainerQuery` + `cardGrid` | eine Spalte | ab 800 px zwei Spalten | zwei Spalten |
| Aktionen zu einem Eintrag | `ActionMenu` (`components/action-menu.tsx`) | Bottom-Sheet | Menü | Menü |
| Rückfrage, Auswahl | `DialogSheet`, `ConfirmDialog` (`components/dialog-sheet.tsx`) | Bottom-Sheet | Dialog | Dialog |

Die Teamliste ist in allen Stufen dasselbe DOM (eine Liste, nur CSS-Grid wechselt), damit Eingaben und offene Einladungen beim Drehen bleiben und Screenreader nichts doppelt lesen. Ihre Stufen sind Container-Tokens (`@tablet:` 640 px, `@desktop:` 960 px in `globals.css`), die Seite nutzt `wide="full"` (ganzer Platz, Rand 16/24 px, Hauptaktion über `action` neben der Überschrift).

Seiten mit Tabelle, Raster oder Liste mit Detail setzen `wide` am `Page` (Tablet quer 1024 px reicht dann für 800 px Container). Liste mit Detail nur, wo es ein eigenes Detail gibt (Meldungen); Aushänge zeigen ihren Text schon in der Karte und bekommen deshalb ein Raster. Nur `md:` und `xl:` für Seitenstufen, kein `lg:` (Strukturtest `layout-stufen.test.ts`); E2E: `ansichten.spec.ts` prüft Handy, Tablet hoch, Tablet quer und Desktop. Die Meldungen haben zusätzlich eine umschaltbare Tafel (Kanban, nur ab `xl:`, Statuswechsel per Knopf, kein Ziehen wegen WCAG 2.5.7); unter `xl` gilt immer die Liste.

Komponenten reagieren per Container-Query (`@container`), nicht per Bildschirmbreite. Keine Weichen nach User-Agent für das Layout. Feste Leisten halten Abstand mit `env(safe-area-inset-*)`.

## Regeln gegen den Einheitslook

1. Keine Verläufe, kein Glas-Effekt, keine Schatten auf ruhenden Karten, keine Emojis.
2. Eine Akzentfarbe. Status nie nur über Farbe (immer Text oder Icon mit Text).
3. Keine Kachel-Startseite mit gleich großen Karten: Start („Heute“, `components/today-list.tsx`) zeigt die Aufgaben der Rolle, Aufgaben mit Akzentrahmen vor ruhigen Infos, leer mit `EmptyState`.
4. Leer: warum leer, wie es sich füllt, höchstens eine Aktion (`EmptyState`).
5. Gleiche Absicht, gleiches Wort: Speichern, Senden, Löschen, Abbrechen.

## Bilder

Master-Dateien in `apps/web/assets/brand/`, daraus `pnpm --filter @malerhub/web assets:icons` (Icons 192/512, maskable 192/512, Badge 96, Apple 180, Favicon). Fehlt ein Master, dient `src/app/icon.svg` als Vorlage.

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
| `icon-master.png` | `public/icons/icon-192.png`, `icon-512.png`, `public/favicon.ico`, `src/app/apple-icon.png` (per `assets:icons`) |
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
