-- Track source-side deletions of Sepidyar V1 sales documents.
-- When a quotation, invoice or returned invoice is confirmed deleted in Sepidar,
-- mark it as removed from source in CRM rather than physically deleting it,
-- preserving protected audit history and linked operational records.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_document_deletions_migration',0));

ALTER TABLE crm.sepidyar_v1_sales_documents
  ADD COLUMN IF NOT EXISTS removed_from_source_at timestamptz;

CREATE INDEX IF NOT EXISTS sepidyar_v1_sales_documents_removed_idx
  ON crm.sepidyar_v1_sales_documents(source_binding, resource, removed_from_source_at)
  WHERE removed_from_source_at IS NOT NULL;

-- View of active (non-removed) Sepidyar V1 sales documents for customer portal and CRM views.
CREATE OR REPLACE VIEW crm.sepidyar_v1_sales_documents_active AS
  SELECT source_binding, resource, external_id, customer_party_ref, quotation_ref,
    customer_name, customer_name_en, party_code, document_number, note,
    sale_type_ref, party_address_ref, document_date, expiration_date,
    currency_ref, delivery_location_ref, price, net_price,
    price_in_base_currency, discount, discount_in_base_currency,
    addition, addition_in_base_currency, tax, tax_in_base_currency,
    duty, duty_in_base_currency, net_price_in_base_currency,
    rate, version, creator, creation_date, last_modifier,
    last_modification_date, closed, fiscal_year_ref, receipt_ref, payment_ref,
    generation, read_at, imported_at
  FROM crm.sepidyar_v1_sales_documents
  WHERE removed_from_source_at IS NULL;

COMMENT ON VIEW crm.sepidyar_v1_sales_documents_active IS
  'Active Sepidyar V1 sales documents (not removed from source). Read-only mirror.';

COMMIT;
