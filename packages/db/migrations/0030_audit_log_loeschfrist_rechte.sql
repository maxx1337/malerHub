-- Löschfrist Audit-Log (12 Monate, docs/privacy.md): nur der Aufräum-Job löscht, und nur Einträge
-- älter als die Frist (Policies in 0029). Lesen nur der Spalten, die zum Löschen nötig sind, keine
-- Inhalte (actor_user_id, details). app_user behält nur SELECT, INSERT (kein DELETE).
GRANT SELECT ("id", "tenant_id", "occurred_at"), DELETE ON "audit_log" TO job_service;
