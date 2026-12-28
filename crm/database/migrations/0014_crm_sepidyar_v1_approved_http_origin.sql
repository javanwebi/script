-- Permit only the operator-approved existing HTTP gateway in addition to HTTPS.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_http_origin_migration',0));
ALTER TABLE crm.sepidyar_v1_sync_config
  DROP CONSTRAINT sepidyar_v1_sync_config_origin_check,
  ADD CONSTRAINT sepidyar_v1_sync_config_origin_check
    CHECK (origin = 'http://78.39.83.109:8585' OR origin ~ '^https://[a-z0-9.-]+(:[0-9]{1,5})?$');
COMMIT;
