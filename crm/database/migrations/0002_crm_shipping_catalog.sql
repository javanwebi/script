-- Additive, local CRM only. Apply after reviewed 0001 and verified backup.
-- No seed tariffs, no changes to orders or Sepidar.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_shipping_catalog_migration',0));
CREATE TABLE crm.shipping_carriers (
 id uuid PRIMARY KEY,
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
 active boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by text NOT NULL
);
CREATE UNIQUE INDEX shipping_carrier_name_unique ON crm.shipping_carriers (lower(btrim(name)));
CREATE TABLE crm.shipping_services (
 id uuid PRIMARY KEY,
 carrier_id uuid NOT NULL REFERENCES crm.shipping_carriers(id) ON DELETE RESTRICT,
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
 description text NOT NULL DEFAULT '' CHECK (length(description) <= 500),
 fee_mode text NOT NULL CHECK (fee_mode IN ('fixed','collect')),
 fee_toman bigint NOT NULL CHECK (fee_toman BETWEEN 0 AND 1000000000),
 active boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by text NOT NULL,
 CHECK (fee_mode <> 'collect' OR fee_toman = 0)
);
CREATE UNIQUE INDEX shipping_service_name_unique ON crm.shipping_services (carrier_id, lower(btrim(name)));
REVOKE ALL ON crm.shipping_carriers,crm.shipping_services FROM PUBLIC;
COMMIT;
