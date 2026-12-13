BEGIN;

CREATE TABLE crm.sepidar_connection_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  base_url text NOT NULL,
  api_key_header_name text NOT NULL,
  login_token_header_name text NOT NULL,
  login_token_prefix text NOT NULL DEFAULT 'Bearer',
  credentials_ciphertext bytea NOT NULL,
  credentials_iv bytea NOT NULL CHECK (octet_length(credentials_iv) = 12),
  credentials_auth_tag bytea NOT NULL CHECK (octet_length(credentials_auth_tag) = 16),
  updated_by text NOT NULL REFERENCES crm.staff_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER crm_revision_touch
AFTER INSERT OR UPDATE OR DELETE ON crm.sepidar_connection_settings
FOR EACH STATEMENT EXECUTE FUNCTION crm.touch_schema_revision();

REVOKE ALL ON TABLE crm.sepidar_connection_settings FROM PUBLIC;

DO $grant_sepidar_credentials$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE crm.sepidar_connection_settings TO service_role';
  END IF;
END;
$grant_sepidar_credentials$;

COMMIT;
