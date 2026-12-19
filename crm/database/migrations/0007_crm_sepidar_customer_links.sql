-- Explicit, source-bound customer link. No existing records are modified or deleted.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidar_customer_links_migration',0));
CREATE TABLE crm.sepidar_customer_links (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  contact_id text NOT NULL,
  source_customer_id text NOT NULL CHECK(source_customer_id ~ '^[0-9]{1,10}$'),
  accounting_code text NOT NULL,
  generation bigint NOT NULL CHECK(generation>0),
  approved_by text NOT NULL,
  first_approved_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_binding, contact_id),
  UNIQUE(source_binding, source_customer_id)
);
-- Runtime snapshots may transactionally replace contact rows, so no cascading FK.
-- Every read rechecks current contact existence, exact unique code and source identity.
ALTER TABLE crm.sepidar_customer_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidar_customer_links FROM PUBLIC;
COMMIT;
