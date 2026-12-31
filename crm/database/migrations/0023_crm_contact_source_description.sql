-- Separates the Sepidar party-type text from the CRM-owned `description` (additive, non-destructive).
-- Synchronization writes source_description only. CRM notes in description are never overwritten.
-- Existing auto-generated values are copied, not cleared, so no customer data is removed.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_contact_source_description_migration',0));

ALTER TABLE crm.contacts ADD COLUMN IF NOT EXISTS source_description text;

UPDATE crm.contacts
   SET source_description = description
 WHERE source_system = 'sepidyar_v1'
   AND source_description IS NULL
   AND description LIKE 'Sepidyar party type:%';

COMMIT;
