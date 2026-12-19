-- Additive compatibility repair for adopted CRM schemas that predate staff credential columns.
-- Existing staff/business records are preserved; legacy password hashes remain NULL until explicitly reset.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_admin_credentials_migration', 0));

ALTER TABLE crm.staff_users
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS password_reset_token_hash text,
  ADD COLUMN IF NOT EXISTS password_reset_expires_at text;

COMMENT ON COLUMN crm.staff_users.password_hash IS
  'Salted scrypt hash used only by CRM staff login; NULL means password recovery is required.';
COMMENT ON COLUMN crm.staff_users.password_reset_token_hash IS
  'Hash of a one-time staff password reset token; never store the raw token.';
COMMENT ON COLUMN crm.staff_users.password_reset_expires_at IS
  'Expiry timestamp for a one-time staff password reset token.';

COMMIT;
