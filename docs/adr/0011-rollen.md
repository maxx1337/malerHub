# 0011 Rollen als feste Referenztabelle

**Status:** angenommen (2026-12-13)

**Entscheidung:** Tabelle `roles` (global, ohne `tenant_id`, für `app_user` nur lesbar) mit festen Schlüsseln `admin`, `office`, `management`, `worker`. Jede Person (`users`) hat genau eine Rolle (`role_key`). Rollen werden per Migration gepflegt, nicht pro Betrieb.

**Folgen:** Policies können Rollen-Schlüssel als Literale verwenden. Feinere Rechte pro Betrieb (z. B. „zuständig für Führerscheinkontrolle“) kommen als eigene Konfiguration/Zuständigkeit, nicht als neue Rolle. Mehrere Rollen pro Person nur per neuem ADR.
