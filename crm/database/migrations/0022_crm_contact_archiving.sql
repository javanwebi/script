-- Customer archive metadata for CRM contacts (additive, non-destructive).
-- Archived contacts are hidden from default working lists; rows, documents and history
-- are retained. Only the CRM writes these columns. Sepidar-owned source columns are untouched.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_contact_archiving_migration',0));

ALTER TABLE crm.contacts ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;
ALTER TABLE crm.contacts ADD COLUMN IF NOT EXISTS archived_at text;
ALTER TABLE crm.contacts ADD COLUMN IF NOT EXISTS archived_by text;
ALTER TABLE crm.contacts ADD COLUMN IF NOT EXISTS archive_reason text;

CREATE INDEX IF NOT EXISTS contacts_active_idx ON crm.contacts(is_archived) WHERE is_archived = false;

COMMIT;
