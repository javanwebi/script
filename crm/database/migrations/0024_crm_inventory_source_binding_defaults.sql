-- Supply a stable CRM-local source binding for records written by the
-- relational snapshot adapter. Existing rows are preserved; no backfill or
-- destructive operation is required. The 64-character value is a namespace
-- identifier, not a credential.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_inventory_source_binding_defaults',0));
DO $migration$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'inventory_locations',
    'inventory_stock_ledger',
    'inventory_receipts',
    'inventory_reservations',
    'inventory_discrepancies',
    'stock_count_sessions',
    'warehouse_exit_checks'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE crm.%I ALTER COLUMN source_binding SET DEFAULT %L',
      table_name,
      rpad('sanatpish-crm-inventory-source-v1',64,'0')
    );
  END LOOP;
END
$migration$;
COMMIT;
