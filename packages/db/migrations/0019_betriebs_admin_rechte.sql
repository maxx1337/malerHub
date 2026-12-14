-- Betriebs-Admin: zurückgehaltene Importläufe freigeben (nur Status) oder verwerfen.
-- Staging-Zeilen hängen per Fremdschlüssel (ON DELETE CASCADE) am Lauf; app_user liest sie weiterhin nicht.
GRANT UPDATE ("status"), DELETE ON "import_runs" TO app_user;
