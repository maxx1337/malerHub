-- Betreiber-Übersicht (ADR 0033): Sync-Läufe im gewählten Betrieb lesen. Nur Laufdaten, nie die
-- Zeilen (import_staging_rows bleibt ohne Recht für operator_service).
GRANT SELECT ("id", "tenant_id", "entity", "chunks_total", "received_chunks", "row_count", "status", "created_at", "completed_at", "applied_at") ON "import_runs" TO operator_service;
