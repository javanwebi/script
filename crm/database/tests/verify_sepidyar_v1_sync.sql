DO $$
DECLARE
  invalid_rejected boolean := false;
  secure_origin_accepted boolean := false;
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
    VALUES (1,repeat('a',64),'http://78.39.83.109:8586',ARRAY['customers'],'ciphertext','pending');
  EXCEPTION WHEN check_violation THEN
    invalid_rejected := true;
  END;
  IF NOT invalid_rejected THEN RAISE EXCEPTION 'SEPIDYAR_V1_SYNC_PLAINTEXT_ORIGIN_ACCEPTED'; END IF;
  INSERT INTO crm.sepidyar_v1_sync_config
    (id,source_binding,origin,resources,encrypted_credentials,state)
  VALUES (1,repeat('c',64),'http://78.39.83.109:8585',ARRAY['customers'],'ciphertext','pending');
  DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1;
  INSERT INTO crm.sepidyar_v1_sync_config
    (id,source_binding,origin,resources,encrypted_credentials,state)
  VALUES (1,repeat('b',64),'https://10.8.0.2:8443',ARRAY['customers','products'],'ciphertext','pending');
  secure_origin_accepted := FOUND;
  DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1;
  IF NOT secure_origin_accepted THEN RAISE EXCEPTION 'SEPIDYAR_V1_SYNC_SECURE_TUNNEL_ORIGIN_REJECTED'; END IF;
END $$;
