BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_official_stock_commitments_migration',0));
CREATE TABLE IF NOT EXISTS crm.official_stock_commitments (
 id text PRIMARY KEY, source_binding text NOT NULL CHECK(length(source_binding)=64),
 reservation_code text NOT NULL, origin_type text NOT NULL CHECK(origin_type IN ('website_request','direct_sale','warehouse_hold')),
 origin_id text NOT NULL, contact_id text, item_ref text NOT NULL, warehouse_ref text NOT NULL,
 fiscal_year_ref text NOT NULL, tracing_ref text NOT NULL DEFAULT '', unit_title text NOT NULL,
 quantity numeric(24,6) NOT NULL CHECK(quantity>0),
 status text NOT NULL CHECK(status IN ('active','released','fulfilled','expired')) DEFAULT 'active',
 expires_at timestamptz NOT NULL, created_by_user_id text, created_by_name text, created_at timestamptz NOT NULL DEFAULT now(),
 released_by_user_id text, released_at timestamptz, release_reason text, linked_document_resource text, linked_document_external_id text,
 CONSTRAINT official_stock_commitments_unique_line UNIQUE(source_binding,reservation_code,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title)
);
CREATE INDEX IF NOT EXISTS official_stock_commitments_active_key_idx ON crm.official_stock_commitments(source_binding,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title,expires_at) WHERE status='active';
CREATE INDEX IF NOT EXISTS official_stock_commitments_origin_idx ON crm.official_stock_commitments(source_binding,origin_type,origin_id);
CREATE INDEX IF NOT EXISTS official_stock_commitments_expiry_idx ON crm.official_stock_commitments(expires_at) WHERE status='active';
ALTER TABLE crm.official_stock_commitments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.official_stock_commitments FROM PUBLIC;
COMMIT;