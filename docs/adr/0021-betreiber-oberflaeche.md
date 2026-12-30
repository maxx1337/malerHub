# 0021 Betreiber-Oberfläche: eigene Konten, eigene Adresse, Rolle `operator_service`

**Status:** angenommen (2026-12-14). Ergänzt [0005](0005-rls-zusaetzlich.md), [0014](0014-anmeldung.md), [0015](0015-entra-pro-betrieb.md), [0016](0016-import-api.md). Seit 2026-12 heißt der Betreiber Provider, die Pfade lauten `/provider` und `/api/provider`.

**Kontext:** Betriebe anlegen, Module schalten, Import-Schlüssel ausgeben, Microsoft-Anmeldung einrichten und den ersten Admin einladen geht bisher nur per Kommandozeile mit der Owner-Verbindung (bzw. Betrieb anlegen nur per SQL). Für weitere Betriebe soll das über eine Weboberfläche gehen. Diese Arbeit ist **mandantenübergreifend** – das widerspricht dem Grundprinzip „jede Anfrage läuft in genau einem Mandanten“ (ADR 0005) und braucht deshalb enge Grenzen. Betreiber sind keine Mitarbeitenden eines Betriebs.

**Entscheidung:**
- **Eigene Betreiber-Konten** (`operators`, `operator_sessions`, `operator_passkeys`), getrennt von `users`. Global (ohne `tenant_id`, wie `verifications`), Rechte nur für `auth_service` (Anmeldung) und `operator_service` (eigene Zeile). Anlegen und Sperren nur per Kommandozeile (`pnpm auth:operator`), nie über die Oberfläche.
- **Anmeldung nur per Passkey** über eine zweite Better-Auth-Instanz (`/api/betreiber/auth`, Cookie-Präfix `malerhub-op`). Ersteinrichtung per Einladungslink (24 h, einmalig, Hash). Sitzung **8 Stunden ohne Verlängerung**, danach neu anmelden. Kein Microsoft-Login, keine Passwörter.
- **Eigene Adresse:** Nur wenn `OPERATOR_URL` gesetzt ist (z. B. `https://betreiber.example.de`). Der Proxy liefert `/betreiber` und `/api/betreiber` nur auf diesem Host aus und auf diesem Host nichts anderes. Passkeys und Cookies sind damit an den Betreiber-Host gebunden; App-Sitzungen gelten dort nicht und umgekehrt. Ohne `OPERATOR_URL` ist die Oberfläche aus. Optional kann Caddy den Host zusätzlich auf IP-Adressen beschränken.
- **Eigene DB-Rolle `operator_service`** (NOLOGIN, kein BYPASSRLS, Zugriff nur über `@malerhub/db/operator`, in der App nur in `server/db.ts`). `app.user_id` = Betreiber-ID; betriebsbezogene Arbeit immer mit gesetztem `app.tenant_id` (wie `job_service`). Rechte:
  - `tenants`: alle sehen, anlegen, Name/Status/Einstellungen ändern (kein Löschen).
  - `import_api_keys`: ohne Hash sehen, anlegen, widerrufen.
  - `entra_configs`: ohne Secret sehen, anlegen/ändern (Secret nur verschlüsselt schreiben).
  - `users`: **nur Personen mit Rolle `admin`** sehen (Name, E-Mail, Status) und anlegen.
  - `invitations`: nur für Admins anlegen/ersetzen.
  - `audit_log`: nur anhängen, mit `actor_user_id = NULL` und `details.operatorId`.
  - **Keine Rechte** auf Fachtabellen (Führerscheinkontrolle, Import-Zeilen, Push, Sitzungen/Passkeys der Betriebe) und kein Lesen des Audit-Logs. Spätere Ausnahmen: Domains ([ADR 0022](0022-eigene-domains.md)) und Stand der Import-Läufe ([ADR 0033](0033-betreiber-uebersicht.md)).
- **Protokoll:** Jede Änderung durch Betreiber landet im Audit-Log des betroffenen Betriebs (nur IDs, `by: "operator"`). Der Admin des Betriebs sieht sie dort; Betriebe sehen damit, was der Betreiber getan hat.
- **Nicht in der Oberfläche:** Betrieb löschen (Datenverlust), Fachdaten ansehen, Personen außer Admins, Betreiber verwalten. Die Kommandozeilen-Werkzeuge bleiben.

**Folgen:**
- Neue Env `OPERATOR_URL` (optional, HTTPS in Produktion, anderer Host als `APP_URL`). DNS + Caddy-Eintrag für den Betreiber-Host.
- Neue NOLOGIN-Rolle `operator_service` (`packages/auth/src/server-setup.ts`).
- Wer `operator_service` missbraucht (Code-Fehler), sieht Betriebsdaten der Stammdaten-Ebene aller Betriebe, aber keine Fachdaten und keine Mitarbeitenden außer Admins.
- Mehrere Betreiber-Rollen (z. B. nur lesen) bräuchten eine neue Entscheidung.
