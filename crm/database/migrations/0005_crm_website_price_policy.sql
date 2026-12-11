-- Local website pricing configuration. No changes to Sepidar, stock, price lists, or orders.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_website_price_policy_migration',0));

CREATE TABLE crm.website_sale_policy (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id=1),
  requested_mode text NOT NULL DEFAULT 'quote_only' CHECK (requested_mode IN ('quote_only','display_price')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);
INSERT INTO crm.website_sale_policy(id,updated_by) VALUES(1,'migration');

CREATE TABLE crm.website_price_grades (
  code text PRIMARY KEY CHECK (code IN ('A','B','C','D','E')),
  adjustment_basis_points integer NOT NULL CHECK (adjustment_basis_points BETWEEN -9999 AND 10000),
  active boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);

CREATE TABLE crm.website_customer_price_grades (
  contact_id text PRIMARY KEY REFERENCES crm.contacts(id) ON DELETE CASCADE,
  grade_code text REFERENCES crm.website_price_grades(code) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);

ALTER TABLE crm.website_sale_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.website_price_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.website_customer_price_grades ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.website_sale_policy,crm.website_price_grades,crm.website_customer_price_grades FROM PUBLIC;
COMMIT;
