# Herkunft der installierten Skills

Öffentliche Skills wurden unverändert kopiert, nach Lesen der SKILL.md (Ausnahme: `__pycache__` entfernt, fehlende Lizenzdatei aus dem Quell-Repo ergänzt). Updates: Quelle erneut prüfen, Diff lesen, dann ersetzen. Lokal geht das mit `npx skills update -g` und anschließendem Kopieren aus `~/.agents/skills/<name>`.

| Skill | Quelle | Commit | Lizenz |
|---|---|---|---|
| `frontend-design` | github.com/anthropics/skills (`skills/frontend-design`) | c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 (LICENSE.txt) |
| `webapp-testing` | github.com/anthropics/skills (`skills/webapp-testing`) | c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 (LICENSE.txt) |
| `react-best-practices` | github.com/vercel-labs/agent-skills (`skills/react-best-practices`, nur SKILL.md + rules/) | 18e8440f8e9eebe072fe1617bf19af957e942a97 | MIT (Angabe in SKILL.md; Repo hat keine LICENSE-Datei) |
| `vercel-composition-patterns` | github.com/vercel-labs/agent-skills (`skills/composition-patterns`) | 18e8440f8e9eebe072fe1617bf19af957e942a97 | MIT (Angabe in SKILL.md und README des Repos) |
| `web-design-guidelines` | github.com/vercel-labs/agent-skills (`skills/web-design-guidelines`); Regeln in `references/command.md` aus github.com/vercel-labs/web-interface-guidelines @ 434b7f91364665f2f733b310ec54809bf8f37937 | 18e8440f8e9eebe072fe1617bf19af957e942a97 | Skill: MIT laut README des Repos; Regeln: MIT (`references/LICENSE`) |
| `ui-ux-pro-max` | github.com/nextlevelbuilder/ui-ux-pro-max-skill (`.claude/skills/ui-ux-pro-max`) | 2fb3173ce9dced5df78755fd71c1bbee421c6701 | MIT (LICENSE) |
| `gdpr-dsgvo-expert` | github.com/borghei/claude-skills (`ra-qm-team/gdpr-dsgvo-expert`) | 8af464db1719d78007b18bb60079f805ab857739 | MIT + Commons Clause (LICENSE): nutzen und weitergeben ja, verkaufen nein |

Projekteigene Skills: `neues-modul`, `db-migration`, `release-check`, `ui-feinschliff`, `codex-imagegen`.

`ui-feinschliff` ist eine eigene Fassung, angelehnt an UIZZE `anti-ui-slop` (github.com/uizze/uizze @ 63e3b0903250dcbefbd13dbcd212afadafc52850, Apache-2.0); `scripts/count-finish.mjs` ist übernommen und geändert. Herkunft und Drittlizenzen in `ui-feinschliff/NOTICE`. Kostenpflichtige UIZZE-Dienste sind nicht enthalten.

Hinweise zur Prüfung (Stand 2026-12-15):

- `gdpr-dsgvo-expert`: skills.sh meldet Snyk „High“ und Socket „gptAnomaly“. Gelesen: Skripte nutzen nur die Python-Standardbibliothek, keine Netzwerkzugriffe; `assets/` enthält absichtlich fehlerhafte Beispieldateien (u. a. ungültiges JSON) als Testmaterial. Inhaltlich gelten bei Abweichungen `docs/privacy.md` und AGENTS.md (z. B. keine Leistungskontrolle).
- `ui-ux-pro-max`: Python-Skripte lesen nur lokale CSV-Daten; `preview.py` verweist auf Google Fonts.
- Bewusst **nicht** übernommen: `agent-browser` (vercel-labs). Doppelt zu Playwright/`webapp-testing` und Chrome DevTools MCP, braucht globale CLI und eigenen Chrome-Download.
