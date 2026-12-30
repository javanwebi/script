-- Sales workflow for Sepidyar-issued quotations.
-- Additive CRM-local metadata only. Source documents and items remain read-only,
-- normalized rows in sepidyar_v1_sales_documents / sepidyar_v1_sales_document_items.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_proforma_delivery_migration',0));

CREATE TABLE IF NOT EXISTS crm.sepidyar_v1_proforma_delivery (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  external_document_id bigint NOT NULL CHECK (external_document_id>0),
  contact_id text,
  source_fingerprint text,
  status text NOT NULL CHECK (status IN (
    'historical','historical_unmatched','closed_in_sepidar','unmatched','needs_review','ready_to_send','sent','viewed',
    'approved','rejected','revision_requested'
  )),
  assigned_to_user_id text,
  reviewed_by_user_id text,
  reviewed_at timestamptz,
  sent_by_user_id text,
  sent_at timestamptz,
  viewed_at timestamptz,
  customer_action text CHECK (customer_action IS NULL OR customer_action IN ('approved','rejected','revision_requested')),
  customer_action_at timestamptz,
  customer_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_binding, external_document_id)
);

ALTER TABLE crm.sepidyar_v1_proforma_delivery ADD COLUMN IF NOT EXISTS source_fingerprint text;

CREATE INDEX IF NOT EXISTS sepidyar_v1_proforma_delivery_status_idx
  ON crm.sepidyar_v1_proforma_delivery(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS sepidyar_v1_proforma_delivery_contact_idx
  ON crm.sepidyar_v1_proforma_delivery(contact_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS crm.sepidyar_v1_proforma_delivery_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  external_document_id bigint NOT NULL CHECK (external_document_id>0),
  contact_id text,
  event_type text NOT NULL CHECK (event_type IN (
    'historical_imported','detected','source_updated','source_closed','reviewed','ready_to_send','sent',
    'viewed','approved','rejected','revision_requested'
  )),
  actor_user_id text,
  actor_name text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sepidyar_v1_proforma_delivery_events_document_idx
  ON crm.sepidyar_v1_proforma_delivery_events(source_binding, external_document_id, created_at);

-- Existing quotations are historical records, not automatically assigned to
-- today's sales queue. Unmatched customers stay blocked from customer delivery.
INSERT INTO crm.sepidyar_v1_proforma_delivery
  (source_binding, external_document_id, contact_id, status, created_at, updated_at)
SELECT d.source_binding, d.external_id, COALESCE(link.contact_id, imported.id),
       CASE WHEN d.closed IS TRUE THEN 'closed_in_sepidar'
            WHEN COALESCE(link.contact_id, imported.id) IS NULL THEN 'historical_unmatched'
            ELSE 'historical' END,
       now(), now()
FROM crm.sepidyar_v1_sales_documents d
LEFT JOIN LATERAL (
  SELECT l.contact_id
  FROM crm.sepidar_customer_links l
  JOIN crm.contacts linked_contact ON linked_contact.id=l.contact_id
  WHERE l.source_binding=d.source_binding
    AND l.source_customer_id=d.customer_party_ref::text
  LIMIT 1
) link ON TRUE
LEFT JOIN crm.contacts imported
  ON imported.source_system='sepidyar_v1'
 AND imported.external_id='sepidyar:' || d.source_binding || ':' || d.customer_party_ref::text
WHERE d.resource='quotations'
ON CONFLICT(source_binding, external_document_id) DO NOTHING;

ALTER TABLE crm.sepidyar_v1_proforma_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_proforma_delivery_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_proforma_delivery FROM PUBLIC;
REVOKE ALL ON crm.sepidyar_v1_proforma_delivery_events FROM PUBLIC;
COMMIT;
