# Herkunft der installierten Skills

Öffentliche Skills wurden unverändert kopiert, nach Lesen der SKILL.md. Updates: Quelle erneut prüfen, Diff lesen, dann ersetzen.

| Skill | Quelle | Commit | Lizenz |
|---|---|---|---|
| `frontend-design` | github.com/anthropics/skills (`skills/frontend-design`) | c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 (LICENSE.txt) |
| `webapp-testing` | github.com/anthropics/skills (`skills/webapp-testing`) | c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 (LICENSE.txt) |
| `react-best-practices` | github.com/vercel-labs/agent-skills (`skills/react-best-practices`, nur SKILL.md + rules/) | 18e8440f8e9eebe072fe1617bf19af957e942a97 | MIT (Angabe in SKILL.md; Repo hat keine LICENSE-Datei) |

Projekteigene Skills: `neues-modul`, `db-migration`, `release-check`.

Bewusst **nicht** übernommen: `web-design-guidelines` (vercel-labs/agent-skills) – fachlich passend (Barrierefreiheit/UX-Audit), aber ohne Lizenzangabe. Bei Bedarf als Plugin nutzen, nicht ins Repo kopieren.
