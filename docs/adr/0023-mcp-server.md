# 0023 MCP-Server für KI-Assistenten

**Status:** angenommen als Konzept (2026-12-14), **Umsetzung später** – erst wenn Fachdaten (Aufträge/Baustellen) in der App sind. Ergänzt [0005](0005-rls-zusaetzlich.md), [0014](0014-anmeldung.md), [0019](0019-hintergrund-jobs.md), [0022](0022-eigene-domains.md).

**Kontext:** KI-Assistenten (z. B. Claude, ChatGPT) sollen im Namen einer angemeldeten Person Daten ihres Betriebs nutzen können („Welche Baustellen sind diese Woche offen?“). Standard dafür ist das [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization): Der MCP-Server ist OAuth-2.1-Resource-Server, Clients finden den Autorisierungsserver über Protected Resource Metadata (RFC 9728) und binden Tokens per `resource` (RFC 8707) an genau diesen Server. Heute gibt es außer Führerscheinkontrolle und Import-Staging kaum Fachdaten – ein MCP-Server brächte noch keinen Nutzen.

**Entscheidung (für die spätere Umsetzung):**
- **MalerHub ist MCP-Server**, Endpunkt `/mcp` in der App (Streamable HTTP, offizielles MCP-TypeScript-SDK). Kein eigener Dienst.
- **Anmeldung:** Better Auth als Autorisierungsserver (MCP-Plugin, OAuth 2.1 mit PKCE, Client ID Metadata Documents statt Dynamic Client Registration, JWT-Access-Token mit `aud` = MCP-Adresse, kurze Laufzeit). Anmeldung per Passkey wie in der App, danach **Einwilligungsseite** auf Deutsch (welcher Assistent, welche Rechte). Bei eigener Adresse (ADR 0022) gelten Aussteller und `aud` je Domain.
- **Mandant und Rechte:** Token → `userId`, `tenantId`, `role`; jeder Werkzeug-Aufruf läuft über `withTenant` (RLS) **und** `authorize()` mit den Rechten der Person. Kein eigener DB-Zugang, keine Rolle mit mehr Rechten.
- **Scopes:** zuerst nur `malerhub:read`; Schreiben (z. B. Meldung anlegen) erst mit eigenem Scope und eigener Entscheidung. Fehlender Scope → `403 insufficient_scope`.
- **Werkzeuge** sind fachliche, eng geschnittene Abfragen (keine freie SQL-/Suchschnittstelle), Ergebnisse auf das Nötige begrenzt. **Nie** angeboten: Führerscheindaten und -fotos, Personal-/Kontaktdaten anderer Personen, Audit-Log, Auswertungen pro Person (keine Leistungs-/Verhaltenskontrolle).
- **Modul `mcp`** pro Betrieb, Standard **aus**; einschalten erst, wenn der Betrieb einen AV-Vertrag mit seinem KI-Anbieter hat (Daten verlassen MalerHub dorthin, ggf. Drittland). Hinweis dazu in der Oberfläche.
- **Protokoll:** jeder Aufruf im Audit-Log (Werkzeug, Client-ID, Objekt-IDs, keine Inhalte). Rate Limit pro Person.
- **Widerruf:** Person sieht verbundene Assistenten in der App und kann sie trennen; Admin kann das Modul abschalten; Sperren einer Person entzieht alle Tokens.

**Folgen:**
- Neue Tabellen für OAuth-Clients/-Tokens (RLS, Skill `db-migration`), neue Abhängigkeit (Better-Auth-MCP-Plugin, MCP-SDK) – vor dem Bau Versionen und Spezifikationsstand neu prüfen.
- Zusätzliche Angriffsfläche (öffentlicher OAuth-Endpunkt); Prüfung mit `security-review` vor Merge.
- Für den Datenschutz: Verzeichnis der Verarbeitungstätigkeiten und Datenschutzhinweis des Betriebs um den KI-Assistenten ergänzen.

**Verworfen:**
- *Lokaler MCP-Server (stdio) mit API-Schlüssel:* Schlüssel liegen auf Geräten, keine Einwilligung pro Person, schwer zu widerrufen.
- *Direkter DB-Zugang für Assistenten:* widerspricht `withTenant`/App-Autorisierung (ADR 0005).
