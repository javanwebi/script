-- Preserve the complete source payload for every imported Sepidyar sales document and line.
-- This is additive and keeps the normalized columns used by existing queries.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_sales_document_payloads',0));
ALTER TABLE crm.sepidyar_v1_sales_documents
  ADD COLUMN IF NOT EXISTS source_payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE crm.sepidyar_v1_sales_document_items
  ADD COLUMN IF NOT EXISTS source_payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE crm.sepidyar_v1_sales_document_item_stocks
  ADD COLUMN IF NOT EXISTS source_payload jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMIT;
