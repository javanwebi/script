DO $$
DECLARE
  accepted boolean := false;
  rejected boolean := false;
BEGIN
  DELETE FROM crm.sepidar_sync_config WHERE id=1;
  INSERT INTO crm.sepidar_sync_config(id,source_binding,resources,state)
  VALUES(1,repeat('c',64),ARRAY[
    'customers','products','prices','warehouses','stock','proformas','invoices',
    'units','properties','customerGroups','saleTypes','currencies','administrativeDivisions'
  ],'pending');
  accepted := FOUND;
  IF NOT accepted THEN RAISE EXCEPTION 'SEPIDAR_ALL_13_RESOURCES_REJECTED'; END IF;
  BEGIN
    UPDATE crm.sepidar_sync_config
    SET resources=resources||ARRAY['unsupported-extra']
    WHERE id=1;
  EXCEPTION WHEN check_violation THEN
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'SEPIDAR_RESOURCE_SELECTION_OVER_LIMIT_ACCEPTED'; END IF;
  rejected := false;
  BEGIN
    UPDATE crm.sepidar_sync_config
    SET resources=ARRAY['customers','unsupported-extra']
    WHERE id=1;
  EXCEPTION WHEN check_violation THEN
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'SEPIDAR_UNKNOWN_RESOURCE_ACCEPTED'; END IF;
  DELETE FROM crm.sepidar_sync_config WHERE id=1;
END $$;
