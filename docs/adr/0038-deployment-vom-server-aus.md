# 0038 Deployment vom Server aus statt über GitHub Actions

**Status:** angenommen (2026-12-28), Dienst umgesetzt in `infra/scripts/release.sh` ([operations.md](../operations.md#deployment)). Der Knopf in der Betreiber-Oberfläche folgt. Ersetzt den Abschnitt „Geplant“ in [0036](0036-staging-auf-einem-server.md).

**Kontext:** Geplant war ein GitHub-Workflow, der sich per SSH am Server anmeldet. Das Repo wird privat: Eine Freigabe vor dem Ausliefern gibt es dort nur mit GitHub Enterprise, geschützte Environments nur in bezahlten Tarifen. Außerdem läge ein Zugang zur Produktion bei GitHub, und SSH müsste für alle Adressen offen bleiben.

**Entscheidung:**
- **Der Server holt sich den Stand selbst.** Der Dienst `malerhub-release@<ordner>` läuft nur auf Befehl eines Menschen (`sudo malerhub-release`), ohne Zeitplan. Ein Merge löst nichts aus.
- **Kein wählbarer Stand:** Ausgeliefert wird genau `origin/main`, und nur, wenn die Workflows `ci.yml` und `infra.yml` beim Push auf `main` für genau diesen Commit grün waren. Fehlt eine Antwort von GitHub, wird nichts ausgeliefert.
- **`deploy.sh` bleibt**, wie es ist, mit allen Prüfungen (Konfiguration, Restore-Test, Restore-Punkt, Health-Check, Sperre). Es kennt weiter keine Branches und ist der Weg für Staging und Notfälle.
- **Zugang zu GitHub nur lesend:** Deploy-Key für den Code, Token nur mit „Actions: read“. GitHub hat keinen Zugang zum Server.
- **Die Images baut weiter der Server.** Damit entfallen Registry und dauerhaftes Registry-Token.
- **Actions nur mit fester Commit-SHA**, weil das Deployment dem Ergebnis der CI vertraut (Strukturtest).
- **Ausgabe im verschlüsselten Speicher** statt im Systemprotokoll: Fehler einer Migration können Werte aus der Datenbank nennen.

**Verworfen:**
- *GitHub Actions mit SSH:* siehe Kontext.
- *Andere CI (CircleCI, Woodpecker):* alle Workflows neu schreiben, ohne das Ausliefern sicherer zu machen.
- *Die Web-App liefert selbst aus:* Sie bräuchte Zugriff auf Docker, also root-Rechte. Eine Lücke in der App öffnete den ganzen Server. Der spätere Knopf hinterlegt deshalb nur einen Auftrag, den der Dienst selbst prüft.

**Folgen:**
- Wer nach `main` mergen kann, bestimmt, was ausgeliefert werden kann. Darum Branch-Schutz (in privaten Repos nur mit bezahltem Tarif) und keine Merges durch KI-Agenten.
- Wer als `malerhub` oder root auf dem Server ist, kann die Prüfung mit `deploy.sh` umgehen. Das ist für Notfälle gewollt, etwa wenn GitHub ausfällt.
- Der Bau belastet den Server einige Minuten, ein Rollback baut den alten Stand neu. Stört das, kommen eine Registry und Images aus der CI dazu.
- Das Token läuft ab (höchstens ein Jahr) und muss erneuert werden.
