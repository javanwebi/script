-- Explicit, auditable association between a website inquiry and a Sepidyar sales document.
-- Additive only. This table does not alter source documents or native CRM proformas.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_inquiry_document_links',0));

CREATE TABLE IF NOT EXISTS crm.sepidyar_v1_inquiry_document_links (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  resource text NOT NULL CHECK(resource IN ('quotations','invoices','returnedInvoices')),
  document_external_id bigint NOT NULL CHECK(document_external_id>0),
  inquiry_external_id text NOT NULL CHECK(length(btrim(inquiry_external_id)) BETWEEN 1 AND 200),
  contact_id text NOT NULL CHECK(length(btrim(contact_id)) BETWEEN 1 AND 200),
  customer_party_ref bigint NOT NULL CHECK(customer_party_ref>0),
  link_state text NOT NULL DEFAULT 'pending_review'
    CHECK(link_state IN ('pending_review','confirmed','conflict','unlinked')),
  match_method text NOT NULL DEFAULT 'manual'
    CHECK(match_method IN ('manual','party_and_lines','external_reference')),
  match_evidence jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK(jsonb_typeof(match_evidence)='object'),
  confirmed_by text,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_binding,resource,document_external_id),
  FOREIGN KEY(source_binding,resource,document_external_id)
    REFERENCES crm.sepidyar_v1_sales_documents(source_binding,resource,external_id)
    ON DELETE CASCADE,
  CHECK (
    (link_state='confirmed' AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
    OR link_state<>'confirmed'
  )
);

CREATE INDEX IF NOT EXISTS sepidyar_v1_inquiry_document_links_inquiry_idx
  ON crm.sepidyar_v1_inquiry_document_links(source_binding,inquiry_external_id,resource);
CREATE INDEX IF NOT EXISTS sepidyar_v1_inquiry_document_links_contact_idx
  ON crm.sepidyar_v1_inquiry_document_links(contact_id,resource,link_state);

ALTER TABLE crm.sepidyar_v1_inquiry_document_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_inquiry_document_links FROM PUBLIC;
COMMIT;
