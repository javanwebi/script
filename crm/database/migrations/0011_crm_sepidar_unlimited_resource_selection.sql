-- Raise the native V101 selection cap to the complete verified resource inventory.
-- Additive migration; does not alter source data or enable any new endpoint.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidar_resource_selection_migration',0));
ALTER TABLE crm.sepidar_sync_config
  DROP CONSTRAINT IF EXISTS sepidar_sync_config_resources_check;
ALTER TABLE crm.sepidar_sync_config
  ADD CONSTRAINT sepidar_sync_config_resources_check
  CHECK (
    cardinality(resources) BETWEEN 1 AND 13 AND
    resources <@ ARRAY['customers','products','prices','warehouses','stock','proformas','invoices',
      'units','properties','customerGroups','saleTypes','currencies','administrativeDivisions']::text[]
  );
COMMIT;
