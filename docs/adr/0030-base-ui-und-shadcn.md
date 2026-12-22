# 0030 Base UI für Bedienmuster, shadcn/ui als Vorlage

**Status:** angenommen, umgesetzt (2026-12-17). Ergänzt [design.md](../design.md) und [qualitaet.md](../qualitaet.md).

**Kontext:** AGENTS.md nannte seit dem Start „Tailwind 4 + shadcn/ui“, `apps/web/components.json` liegt seit 2026-12-14 im Repo. Geholt wurde aber nie eine shadcn-Komponente. Für das Menü „Mehr“ am Handy (Bottom-Sheet) kam am 2026-12-17 direkt `@base-ui/react` dazu, weil Base UI den CSP-Nonce über `CSPProvider` übernimmt (die App erlaubt kein `'unsafe-inline'` für Skripte). Eine Entscheidung dazu war nicht festgehalten. Seit Juli 2026 nutzt shadcn/ui selbst Base UI als Standard-Unterbau (Radix bleibt wählbar).

**Entscheidung:**
- **Base UI ist die einzige Bibliothek für Bedienmuster** mit Tastatur-, Fokus- und Screenreader-Logik: Dialog, Bottom-Sheet, Menü, Auswahlliste, Combobox, Tabs, Toast, Tooltip und Ähnliches. Kein Radix, kein React Aria, kein Headless UI oder Ariakit, kein Eigenbau solcher Muster. Importe nur über Unterpfade (`@base-ui/react/dialog`), damit nur genutzte Bausteine geladen werden.
- **Datum: natives `<input type="date">`.** Base UI hat keinen Kalender. Am Handy öffnet das Feld die Auswahl des Systems (groß, vertraut, Deutsch). Wird ein eingebetteter Kalender nötig (z. B. Plantafel), vorher dieses ADR neu bewerten, statt still eine zweite Bibliothek zu holen.
- **shadcn/ui ist Vorlage, keine Abhängigkeit:** Fehlt ein Baustein, wird die Base-UI-Variante aus der shadcn-Registry geholt (`shadcn add`, Code landet im Repo), dann auf die Tokens aus design.md umgestellt (Farben, Radien 8/12/voll, Touch-Ziele 48/56 px, Deutsch). Ergebnis ist ein eigener Baustein unter `apps/web/src/components/`, der wie alle Bausteine in qualitaet.md eingetragen wird.
- **Einfache Elemente bleiben eigene Tailwind-Komponenten** (`Button`, `Notice`, `EmptyState`, `DataTable`): Sie brauchen keine Bedienlogik, und eine Vorlage spart dort nichts.
- **Vor dem ersten `shadcn add`** `components.json` auf Base UI und den Komponentenordner prüfen; die Vorlage darf keine Inline-Skripte ohne Nonce, keine externen Schriften und keine Tailwind-Palettenfarben mitbringen (Strukturtest `design-tokens.test.ts`).

**Alternativen:**
- *React Aria (Adobe, `react-aria-components`):* die gründlichste Bibliothek für Barrierefreiheit, mit Kalender, Datumsfeld und Lokalisierung für über 30 Sprachen, Touch-Verhalten auf Android und iOS gut abgestimmt. Nicht gewählt, weil Base UI schon im Einsatz ist (Bottom-Sheet, `CSPProvider` für den Nonce), die shadcn-Vorlagen auf Base UI passen und zwei Bibliotheken doppelte Regeln, doppelten Code und zwei Update-Zyklen bedeuten. Für die heutigen Muster (Formulare, Listen, Dialoge, Sheets) fehlt Base UI nichts. Der fehlende Kalender ist der einzige echte Vorteil von React Aria hier; er ist der Auslöser, die Wahl neu zu prüfen.
- *Radix (bisheriger shadcn-Standard):* ältere Grundlage, shadcn ist selbst auf Base UI umgestiegen. Verworfen.
- *Alles selbst bauen:* Fokusfalle, Escape, Screenreader-Ansagen und Touch-Gesten sind fehleranfällig. Verworfen.

**Folgen:**
- Eine Bibliothek für alle Bedienmuster: gleiches Verhalten, CSP gelöst, ein Paket zu pflegen.
- Vorlagen sparen Zeit bei Dialog, Formularfeld, Bestätigen (die noch fehlenden Bausteine aus qualitaet.md), der Code gehört danach uns und folgt nicht automatisch Updates der Registry.
- AGENTS.md (Stack) und qualitaet.md (Abschnitt 2) verweisen auf diese Entscheidung.
- Strukturtest `apps/web/src/ui-libraries.test.ts`: keine Radix-, React-Aria-, Headless-UI- oder Ariakit-Pakete in den `package.json`-Dateien und im App-Code, Base UI nur über Unterpfade.
