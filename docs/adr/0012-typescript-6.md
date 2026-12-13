# 0012 TypeScript 6.0 statt 7.0

**Status:** angenommen (2026-12-13)

**Kontext:** TypeScript 7.0 (nativer Compiler) ist aktuell `latest`. Next.js und andere Werkzeuge nutzen die JavaScript-API von TypeScript.

**Entscheidung:** Vorerst TypeScript `~6.0`, strict. Die Kompatibilität des Stacks mit 7.0 wurde nicht geprüft; Umstieg, sobald Next.js 7.0 offiziell unterstützt.

**Folgen:** Renovate schlägt den Major-Wechsel vor; dann gezielt prüfen.
