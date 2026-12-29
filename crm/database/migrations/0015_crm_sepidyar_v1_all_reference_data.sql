-- Additive relational storage for verified Sepidyar V1 reference endpoints.
-- Existing rows are preserved. External IDs are immutable per source/resource.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_all_reference_data_migration',0));

ALTER TABLE crm.sepidyar_v1_sync_config
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_config_resources_check;
ALTER TABLE crm.sepidyar_v1_sync_config
  ADD CONSTRAINT sepidyar_v1_sync_config_resources_check CHECK (
    cardinality(resources) BETWEEN 1 AND 14 AND
    resources <@ ARRAY[
      'customers','products','stockSummary','warehouses',
      'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies',
      'quotations','invoices','returnedInvoices'
    ]::text[]
  );

ALTER TABLE crm.sepidyar_v1_sync_resource_state
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_resource_state_resource_check;
ALTER TABLE crm.sepidyar_v1_sync_resource_state
  ADD CONSTRAINT sepidyar_v1_sync_resource_state_resource_check CHECK (
    resource IN (
      'customers','products','stockSummary','warehouses',
      'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies',
      'quotations','invoices','returnedInvoices'
    )
  );

ALTER TABLE crm.sepidyar_v1_sync_snapshots
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_snapshots_resource_check;
ALTER TABLE crm.sepidyar_v1_sync_snapshots
  ADD CONSTRAINT sepidyar_v1_sync_snapshots_resource_check CHECK (
    resource IN (
      'customers','products','stockSummary','warehouses',
      'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies',
      'quotations','invoices','returnedInvoices'
    )
  );

CREATE TABLE IF NOT EXISTS crm.sepidyar_v1_reference_records (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  resource text NOT NULL CHECK(resource IN (
    'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'
  )),
  external_id bigint NOT NULL CHECK(external_id>0),
  party_ref bigint,
  is_main smallint,
  type_code smallint,
  phone text,
  address text,
  location_ref bigint,
  zip_code text,
  title text,
  city_title text,
  province_title text,
  item_ref bigint,
  stock_ref bigint,
  stock_code text,
  stock_title text,
  item_title text,
  item_code text,
  number text,
  parent_ref bigint,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_binding,resource,external_id),
  CHECK (
    (resource='partyPhones' AND party_ref IS NOT NULL AND phone IS NOT NULL) OR
    (resource='partyAddresses' AND party_ref IS NOT NULL AND address IS NOT NULL) OR
    (resource='itemStocks' AND item_ref IS NOT NULL AND stock_ref IS NOT NULL) OR
    (resource='units' AND title IS NOT NULL) OR
    (resource='saleTypes' AND title IS NOT NULL) OR
    (resource='locations' AND title IS NOT NULL) OR
    (resource='currencies' AND title IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS sepidyar_v1_reference_party_idx
  ON crm.sepidyar_v1_reference_records(source_binding,party_ref)
  WHERE party_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS sepidyar_v1_reference_item_stock_idx
  ON crm.sepidyar_v1_reference_records(source_binding,item_ref,stock_ref)
  WHERE item_ref IS NOT NULL;

ALTER TABLE crm.sepidyar_v1_reference_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_reference_records FROM PUBLIC;
COMMIT;
