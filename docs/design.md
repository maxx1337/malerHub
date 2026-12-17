# Design-System

Verbindlich für alle Oberflächen. Abnahme mit Skill `ui-feinschliff`. Ziel: ruhig, klar, eigenständig; Baustelle (Android, Handschuhe, Sonne), Büro (Rechner, viel Information), Geschäftsführung (iPhone).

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
| `warning` / `-subtle` | `#8a5a00` / `#fff4db` | `#e8b04b` / `#2b2210` | wartet, Frist |

- **Schrift:** Atkinson Hyperlegible Next (`next/font/google`, beim Bauen selbst gehostet). Größen 14 / 16 / **18 (Grundschrift)** / 20 / 24 / 30 px. Gewichte 400 / 600 / 700. Zahlen in Tabellen `tabular-nums`.
- **Abstände:** 4-px-Raster: 4 / 8 / 12 / 16 / 24 / 32 / 48.
- **Radien:** 8 px (Zeile, kleines Element), 12 px (`rounded-xl`: Knopf, Karte, Hinweis, Sheet oben), voll (Avatar, Zähler). Keine anderen.
- **Flächen statt Schatten:** Ruhende Elemente ohne Schatten. `shadow-float` nur für schwebende Ebenen (Sheet, Dialog, Menü).
- **Icons:** `lucide-react`, 20 px in Listen, 24 px in Navigation, Strich 2. Immer mit Text, außer Schließen/Zurück mit `aria-label`.
- **Touch:** Hauptaktionen 56 px (`min-h-14`), sonst mindestens 48 px.
- **Bewegung:** Sheet 240 ms, Dialog 160 ms, `cubic-bezier(0.2, 0, 0, 1)`. Navigation ohne Animation. `prefers-reduced-motion` schaltet ab.

## Layout-Stufen

| | Handy (< 768 px) | Tablet (768 bis 1279 px) | Desktop (≥ 1280 px) |
|---|---|---|---|
| Navigation | Bottom-Navigation (max. 4 + „Mehr“) | Navigation Rail | Sidebar, einklappbar |
| Liste mit Detail | Liste, Tipp öffnet Route | quer (Container ≥ 840 px): Liste + Detail | Liste + Detail |
| Aktionen | Bottom-Sheet | Menü | Menü, Rechtsklick, Tastenkürzel |
| Bestätigen | Bottom-Sheet | Dialog | Dialog |

Umsetzung: `components/app-shell.tsx` (Bereiche aus `server/nav.ts`, Icon und Kurztext je Bereich dort in `META`). Bottom-Navigation zeigt Start und die ersten drei Bereiche, der Rest liegt im Bottom-Sheet „Mehr“ (Base UI Drawer, wischbar) samt Abmelden. Rail 104 px, Sidebar 256 px; Einklappen merkt sich das Cookie `sidebar`. Neue Bereiche brauchen einen Eintrag in `META`, sonst erscheinen sie mit Punkte-Icon. Der Zurück-Link nach „Start“ entfällt ab Tablet. Tastatur: Strg+K (Mac: Cmd+K) oder „/“ öffnet überall die Suche `/suche` (auf der Suchseite: Feld fokussieren).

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
