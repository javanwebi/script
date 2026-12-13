-- Local settlement-to-order bridge. No Sepidar write or financial journal posting.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_checkout_settlement_migration',0));
CREATE TABLE crm.quote_checkout_settlements (
 checkout_id uuid PRIMARY KEY REFERENCES crm.quote_checkout_requests(id) ON DELETE RESTRICT,
 order_id text NOT NULL UNIQUE,
 method text NOT NULL CHECK(method IN ('online','credit','check')),
 source text NOT NULL CHECK(source IN ('verified_gateway','verified_credit','verified_check')),
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 160),
 verified_at timestamptz NOT NULL,
 amount bigint NOT NULL CHECK(amount>0 AND amount<=9007199254740991),
 currency text NOT NULL CHECK(currency IN ('IRR','TOMAN')),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 CHECK((method='online' AND source='verified_gateway') OR (method='credit' AND source='verified_credit') OR (method='check' AND source='verified_check')),
 UNIQUE(source,reference)
);
REVOKE ALL ON crm.quote_checkout_settlements FROM PUBLIC;
COMMIT;
