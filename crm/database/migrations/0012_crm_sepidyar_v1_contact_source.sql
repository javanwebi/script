-- Give imported V1 parties an explicit source identity without changing manual CRM ownership.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_contact_source_migration',0));
ALTER TABLE crm.contacts
  DROP CONSTRAINT IF EXISTS contacts_source_system_check;
ALTER TABLE crm.contacts
  ADD CONSTRAINT contacts_source_system_check
  CHECK (source_system IN ('sanatpish','crm','excel','sepidyar_v1'));
-- Safely reclassify only records carrying the importer-owned external ID prefix.
UPDATE crm.contacts
SET source_system='sepidyar_v1'
WHERE source_system='crm' AND external_id LIKE 'sepidyar:%';
COMMIT;
