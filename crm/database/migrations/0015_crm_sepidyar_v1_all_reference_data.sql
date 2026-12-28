-- Additive storage for verified Sepidyar V1 reference endpoints.
-- Existing rows are preserved. External IDs are immutable per source/resource.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_all_reference_data_migration',0));

ALTER TABLE crm.sepidyar_v1_sync_config
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_config_resources_check;
ALTER TABLE crm.sepidyar_v1_sync_config
  ADD CONSTRAINT sepidyar_v1_sync_config_resources_check CHECK (
    cardinality(resources) BETWEEN 1 AND 11 AND
    resources <@ ARRAY[
      'customers','products','stockSummary','warehouses',
      'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'
    ]::text[]
  );

ALTER TABLE crm.sepidyar_v1_sync_resource_state
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_resource_state_resource_check;
ALTER TABLE crm.sepidyar_v1_sync_resource_state
  ADD CONSTRAINT sepidyar_v1_sync_resource_state_resource_check CHECK (
    resource IN (
      'customers','products','stockSummary','warehouses',
      'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'
    )
  );

ALTER TABLE crm.sepidyar_v1_sync_snapshots
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_snapshots_resource_check;
ALTER TABLE crm.sepidyar_v1_sync_snapshots
  ADD CONSTRAINT sepidyar_v1_sync_snapshots_resource_check CHECK (
    resource IN (
      'customers','products','stockSummary','warehouses',
      'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'
    )
  );

CREATE TABLE crm.sepidyar_v1_reference_records (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  resource text NOT NULL CHECK(resource IN (
    'partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'
  )),
  external_id bigint NOT NULL CHECK(external_id>0),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_binding,resource,external_id)
);

CREATE INDEX sepidyar_v1_reference_resource_idx
  ON crm.sepidyar_v1_reference_records(source_binding,resource,external_id);

ALTER TABLE crm.sepidyar_v1_reference_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_reference_records FROM PUBLIC;
COMMIT;
