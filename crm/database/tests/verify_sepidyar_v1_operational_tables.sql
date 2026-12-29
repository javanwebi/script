DO $$
DECLARE
  invalid_rejected boolean := false;
BEGIN
  IF to_regclass('crm.sepidyar_v1_products') IS NULL OR
     to_regclass('crm.sepidyar_v1_warehouses') IS NULL OR
     to_regclass('crm.sepidyar_v1_stock_balances') IS NULL OR
     to_regclass('crm.sepidyar_v1_reference_records') IS NULL OR
     to_regclass('crm.sepidyar_v1_sales_documents') IS NULL OR
     to_regclass('crm.sepidyar_v1_sales_document_items') IS NULL OR
     to_regclass('crm.sepidyar_v1_sales_document_item_stocks') IS NULL THEN
    RAISE EXCEPTION 'SEPIDYAR_V1_OPERATIONAL_TABLES_MISSING';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_products'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_warehouses'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_stock_balances'::regclass) THEN
    RAISE EXCEPTION 'SEPIDYAR_V1_OPERATIONAL_RLS_MISSING';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='crm'
      AND table_name IN ('sepidyar_v1_products','sepidyar_v1_warehouses','sepidyar_v1_stock_balances','sepidyar_v1_reference_records')
      AND data_type IN ('json','jsonb')
  ) THEN
    RAISE EXCEPTION 'SEPIDYAR_V1_OPERATIONAL_JSON_COLUMN_FORBIDDEN';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_reference_records'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_sales_documents'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_sales_document_items'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='crm.sepidyar_v1_sales_document_item_stocks'::regclass) THEN
    RAISE EXCEPTION 'SEPIDYAR_V1_REFERENCE_OR_DOCUMENT_RLS_MISSING';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='crm'
      AND table_name IN ('sepidyar_v1_sales_documents','sepidyar_v1_sales_document_items','sepidyar_v1_sales_document_item_stocks')
      AND data_type IN ('json','jsonb')
  ) THEN
    RAISE EXCEPTION 'SEPIDYAR_V1_SALES_DOCUMENT_JSON_COLUMN_FORBIDDEN';
  END IF;
  DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1;
  INSERT INTO crm.sepidyar_v1_sync_config
    (id,source_binding,origin,resources,encrypted_credentials,state)
  VALUES(1,repeat('d',64),'https://v1-dependency-check.example.test',
    ARRAY['customers','products','warehouses','stockSummary'],'ciphertext','pending');
  DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1;
  BEGIN
    INSERT INTO crm.sepidyar_v1_sync_config
      (id,source_binding,origin,resources,encrypted_credentials,state)
    VALUES(1,repeat('d',64),'https://v1-dependency-check.example.test',
      ARRAY['stockSummary'],'ciphertext','pending');
  EXCEPTION WHEN check_violation THEN
    invalid_rejected := true;
  END;
  DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1;
  IF NOT invalid_rejected THEN RAISE EXCEPTION 'SEPIDYAR_V1_STOCK_WITHOUT_DEPENDENCIES_ACCEPTED'; END IF;
END $$;
