DO $$
DECLARE
  invalid_rejected boolean := false;
BEGIN
  IF to_regclass('crm.sepidyar_v1_sync_config') IS NULL OR
     to_regclass('crm.sepidyar_v1_sync_resource_state') IS NULL OR
     to_regclass('crm.sepidyar_v1_sync_snapshots') IS NULL THEN
    RAISE EXCEPTION 'SEPIDYAR_V1_SYNC_TABLES_MISSING';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_sync_config'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_sync_resource_state'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_sync_snapshots'::regclass) THEN
    RAISE EXCEPTION 'SEPIDYAR_V1_SYNC_RLS_MISSING';
  END IF;
  BEGIN
    INSERT INTO crm.sepidyar_v1_sync_config
      (id,source_binding,origin,resources,encrypted_credentials,state)
    VALUES (1,repeat('a',64),'http://78.39.83.109:8585',ARRAY['customers'],'ciphertext','pending');
  EXCEPTION WHEN check_violation THEN
    invalid_rejected := true;
  END;
  IF NOT invalid_rejected THEN RAISE EXCEPTION 'SEPIDYAR_V1_SYNC_PLAINTEXT_ORIGIN_ACCEPTED'; END IF;
END $$;
