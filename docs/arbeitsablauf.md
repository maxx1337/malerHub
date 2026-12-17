# Arbeitsablauf mit Agenten

Ziel: Menschen schreiben Aufgaben und geben Ergebnisse frei. Dazwischen arbeiten Agenten selbstständig.

```
Issue (Vorlage) ──Label "agent"──▶ Agent ──▶ PR ──▶ CI + KI-Review ──▶ Agent bessert nach ──▶ Mensch merged
                                     └─ unklar oder 🔒: Rückfrage im Issue, Label "braucht-entscheidung"
nächtliche Musterprüfung ──▶ höchstens 3 Issues (Label "qualitaet") ──▶ Mensch wählt aus
```

## Aufgaben schreiben

Vorlagen unter „New issue“ (`.github/ISSUE_TEMPLATE/`). Kurz reicht: Qualität regelt [qualitaet.md](qualitaet.md), sie muss nicht in die Aufgabe.

## Prompt für Agenten

Für Routinen, GitHub Action oder eine Sitzung von Hand:

```text
Bearbeite Issue #<nr> in maxx1337/malerhub.

1. Lies AGENTS.md, docs/qualitaet.md und das Issue samt Kommentaren. Unklar oder 🔒-Thema (AGENTS.md,
   „Vorher den Menschen fragen“)? Dann nur Rückfragen mit Vorschlag als Kommentar, Label
   `braucht-entscheidung`, aufhören.
2. Muster bestimmen, vorhandene Bausteine suchen (codegraph_explore), Plan in fünf Zeilen.
3. Bug: zuerst der Test, der den Fehler zeigt. Feature: Test für das neue Verhalten.
4. Umsetzen inklusive Standard des Musters (docs/qualitaet.md).
5. UI berührt: Skill ui-feinschliff inklusive Kritik im getrennten Kontext.
6. Definition of Done aus AGENTS.md.
7. Branch claude/<nr>-<kurz>, kleine Commits, PR mit Was, Warum, Abwägung (wiederverwendet oder neu),
   Musterabgleich, „Closes #<nr>“.
8. CI und Review-Kommentare selbst nacharbeiten, bis grün. Nie selbst mergen.
```

## Automatisieren (einmal einrichten)

| Schritt | Wo | Kosten |
|---|---|---|
| Labels `agent`, `braucht-entscheidung`, `qualitaet`, `in-arbeit` anlegen | GitHub, Issues → Labels | keine |
| Offene Punkte aus [aufgaben.md](aufgaben.md) als Issues anlegen, 🔒 als `braucht-entscheidung` | GitHub | keine |
| Branch-Schutz `main`: CI grün und eine Freigabe nötig | GitHub, Settings → Branches | keine |
| Routine „Issue bearbeiten“: GitHub-Ereignis „Issue mit Label `agent`“, Prompt oben | claude.ai/code/routines | im Claude-Abo |
| Routine „Musterprüfung“: nachts eine Seite gegen qualitaet.md prüfen, höchstens drei Issues mit Label `qualitaet` | claude.ai/code/routines | im Claude-Abo |
| Routine „Wochenbericht“: erledigte PRs, offene Rückfragen, CHANGELOG-Entwurf | claude.ai/code/routines | im Claude-Abo |
| Alternative zu den Routinen: GitHub Action `anthropics/claude-code-action@v1` auf `@claude` oder Label | `.github/workflows/` | API-Schlüssel, Kosten je Lauf: vorher freigeben |

Höchstens zwei Agenten gleichzeitig; `in-arbeit` zeigt, dass ein Issue vergeben ist. Agenten mergen nie, sehen keine Secrets und nutzen keine echten Daten.

Beim Menschen bleibt: Issues schreiben oder freigeben, Rückfragen beantworten, PRs ansehen und mergen.
