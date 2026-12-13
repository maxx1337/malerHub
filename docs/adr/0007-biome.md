# 0007 Biome für Lint und Format

**Status:** angenommen (2026-12-13)

**Entscheidung:** Biome statt ESLint + Prettier: ein Tool, schnell, eine Konfiguration (`biome.json`). Projektregeln, z. B. Importverbot für rohen DB-Zugriff in `apps/*` (`noRestrictedImports`).

**Folgen:** Next.js-spezifische ESLint-Regeln entfallen; bei Bedarf gezielt nachrüsten.
