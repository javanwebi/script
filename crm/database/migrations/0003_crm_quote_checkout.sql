-- Local website/CRM checkout requests only. No official accounting documents.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_quote_checkout_migration',0));
CREATE TABLE crm.quote_checkout_requests (
 id uuid PRIMARY KEY,
 inquiry_id text NOT NULL UNIQUE,
 quote_revision integer NOT NULL CHECK(quote_revision>0),
 customer_id text NOT NULL,
 auth_user_id uuid NOT NULL,
 document_id text NOT NULL,
 document_number text NOT NULL,
 currency text NOT NULL CHECK(currency IN ('IRR','TOMAN')),
 subtotal bigint NOT NULL CHECK(subtotal>=0),
 tax_amount bigint NOT NULL CHECK(tax_amount>=0),
 document_total bigint NOT NULL CHECK(document_total=subtotal+tax_amount),
 shipping_service_id uuid NOT NULL REFERENCES crm.shipping_services(id) ON DELETE RESTRICT,
 shipping_revision integer NOT NULL CHECK(shipping_revision>0),
 carrier_revision integer NOT NULL CHECK(carrier_revision>0),
 carrier_name text NOT NULL,
 service_name text NOT NULL,
 shipping_mode text NOT NULL CHECK(shipping_mode IN ('fixed','collect')),
 shipping_amount bigint NOT NULL CHECK(shipping_amount>=0),
 final_amount bigint NOT NULL CHECK(final_amount=document_total+shipping_amount AND final_amount>0 AND final_amount<=9007199254740991),
 payment_method text NOT NULL CHECK(payment_method IN ('online','credit','check')),
 payment_term_days integer CHECK(payment_term_days BETWEEN 1 AND 365),
 payment_status text NOT NULL CHECK(payment_status IN ('awaiting_gateway','awaiting_credit_review','awaiting_check_review')),
 address_id uuid NOT NULL,
 shipping_address text NOT NULL,
 recipient_name text NOT NULL,
 recipient_phone text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(shipping_mode<>'collect' OR shipping_amount=0),
 CHECK((payment_method='online' AND payment_term_days IS NULL AND payment_status='awaiting_gateway') OR
 (payment_method='credit' AND payment_term_days IS NOT NULL AND payment_status='awaiting_credit_review') OR
 (payment_method='check' AND payment_term_days IS NOT NULL AND payment_status='awaiting_check_review'))
);
CREATE INDEX quote_checkout_customer_idx ON crm.quote_checkout_requests(auth_user_id,created_at DESC);
CREATE TABLE crm.quote_checkout_lines (
 checkout_id uuid NOT NULL REFERENCES crm.quote_checkout_requests(id) ON DELETE RESTRICT,
 position integer NOT NULL CHECK(position>=0),
 sku text NOT NULL,
 title text NOT NULL,
 unit text NOT NULL,
 quantity bigint NOT NULL CHECK(quantity>0),
 unit_price bigint NOT NULL CHECK(unit_price>=0),
 line_total bigint NOT NULL CHECK(line_total>=0),
 PRIMARY KEY(checkout_id,position)
);
REVOKE ALL ON crm.quote_checkout_requests,crm.quote_checkout_lines FROM PUBLIC;
COMMIT;
