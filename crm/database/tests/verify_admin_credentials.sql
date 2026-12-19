DO $$
DECLARE
  missing_columns text[];
BEGIN
  SELECT array_agg(required.column_name)
    INTO missing_columns
  FROM (VALUES
    ('password_hash'),
    ('password_reset_token_hash'),
    ('password_reset_expires_at')
  ) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM information_schema.columns c
    WHERE c.table_schema = 'crm'
      AND c.table_name = 'staff_users'
      AND c.column_name = required.column_name
  );

  IF missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'CRM_ADMIN_CREDENTIAL_COLUMNS_MISSING: %', array_to_string(missing_columns, ',');
  END IF;
END $$;

SELECT 'CRM_ADMIN_CREDENTIAL_SCHEMA_OK' AS result;
