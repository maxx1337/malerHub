# 0016 Import-API: API-Schlüssel pro Betrieb, Rolle `import_service`, generisches Staging

**Status:** angenommen (2026-12-13). Ergänzt [0005](0005-rls-zusaetzlich.md), [0013](0013-winworker-sync-vertrag.md), [0014](0014-anmeldung.md).

**Kontext:** Der Sync-Dienst im Büro hat keinen angemeldeten Benutzer, nur einen API-Schlüssel. Der Mandant muss sich allein aus dem Schlüssel ergeben, ohne `withTenant` mit einer erfundenen Person.

**Entscheidung:**
- **API-Schlüssel** `mh_imp_` + 32 Zufallsbytes (base64url). Gespeichert nur SHA-256-Hash und ein kurzes Präfix zum Wiedererkennen. Anlage/Widerruf durch den Betreiber (`pnpm db:import-key`); Admins dürfen Schlüssel ohne Hash sehen und widerrufen; Anlage und Widerruf auch in der Betreiber-Oberfläche ([ADR 0021](0021-betreiber-oberflaeche.md)).
- **Eigene DB-Rolle `import_service`** (NOLOGIN, kein BYPASSRLS), gleiches Muster wie `auth_service`: Transaktion mit `SET LOCAL ROLE import_service`, Schlüssel per Hash finden (nur gültige sichtbar), dann `app.tenant_id` auf dessen Betrieb setzen und prüfen, dass der Betrieb aktiv ist. Danach greifen normale Mandanten-Policies. Rechte nur auf `import_runs`, `import_staging_rows` sowie wenige Spalten von `import_api_keys`/`tenants`. Zugriff über `@malerhub/db/import`, in der App nur in `server/db.ts`.
- **Generisches Staging:** `import_runs` (Lauf je Entität, empfangene Blöcke, Status) und `import_staging_rows` (`external_id` + geprüfte Zeile als JSONB). Die Prüfung macht der Zod-Vertrag; die Übernahme in typisierte Fachtabellen macht ein pg-boss-Job ([ADR 0024](0024-stammdaten-uebernahme.md)).
- **Schnappschuss-Regeln serverseitig:** Blöcke idempotent; andere Blockanzahl im selben Lauf → 409. Vollständiger Lauf ersetzt den vorigen (ältere werden gelöscht). Ist er kleiner als 50 % des letzten übernommenen (ab 10 Zeilen), wird er als `held` zurückgehalten und der alte bleibt. Unvollständige Läufe verfallen nach 24 h.
- **Schutz am Endpunkt:** Rate Limit im Speicher (120/min je IP vor der Schlüsselprüfung, 60/min je Schlüssel), Body max. 1 MB, Antworten und Logs ohne Inhalte.

**Folgen:**
- Die Login-Rolle der App braucht zusätzlich `GRANT import_service TO app_login` (siehe [security.md](../security.md#datenbank-rollen)).
- Rate Limit gilt pro App-Instanz; bei mehreren Instanzen auf Postgres umstellen.
- `app_user` hat keinen Zugriff auf Staging-Zeilen (Namen von Mitarbeitenden/Kunden); nur Laufstatus für Admin/Büro.
- Freigabe von `held`-Läufen: Admin unter „WinWorker-Importe“ (übernehmen ersetzt den alten Stand, verwerfen behält ihn; Audit). Übernahme in Fachtabellen: Kunden und Baustellen per Job, siehe [0024](0024-stammdaten-uebernahme.md).
