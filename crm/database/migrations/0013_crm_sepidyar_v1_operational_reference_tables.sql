-- Normalized, source-owned V1 reference and inventory tables.
-- These are separate from manually maintained CRM price lists and catalog rows.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_operational_tables_migration',0));

ALTER TABLE crm.sepidyar_v1_sync_config
  ADD CONSTRAINT sepidyar_v1_stock_dependencies_check
  CHECK (
    NOT ('stockSummary'=ANY(resources)) OR
    ('products'=ANY(resources) AND 'warehouses'=ANY(resources))
  );

CREATE TABLE crm.sepidyar_v1_products (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  external_id bigint NOT NULL CHECK(external_id>0),
  code text NOT NULL,
  title text NOT NULL,
  unit_title text NOT NULL,
  unit_ref bigint NOT NULL CHECK(unit_ref>0),
  sale_unit_ref bigint,
  sellable boolean NOT NULL,
  is_active boolean NOT NULL,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  raw_record jsonb NOT NULL CHECK(jsonb_typeof(raw_record)='object'),
  PRIMARY KEY(source_binding,external_id)
);

CREATE TABLE crm.sepidyar_v1_warehouses (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  external_id bigint NOT NULL CHECK(external_id>0),
  code bigint NOT NULL,
  title text NOT NULL,
  phone text,
  address text,
  account_sl_ref bigint,
  is_active boolean NOT NULL,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  raw_record jsonb NOT NULL CHECK(jsonb_typeof(raw_record)='object'),
  PRIMARY KEY(source_binding,external_id)
);

CREATE TABLE crm.sepidyar_v1_stock_balances (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  external_id bigint NOT NULL CHECK(external_id>0),
  item_ref bigint NOT NULL,
  warehouse_ref bigint NOT NULL,
  tracing_ref bigint,
  unit_ref bigint NOT NULL,
  fiscal_year_ref bigint NOT NULL,
  input_quantity numeric NOT NULL,
  output_quantity numeric NOT NULL,
  quantity numeric NOT NULL,
  sale_quantity numeric NOT NULL,
  sale_with_reserve_quantity numeric NOT NULL,
  feed_from_closing_operation boolean NOT NULL,
  item_code text NOT NULL,
  item_title text NOT NULL,
  stock_code text NOT NULL,
  stock_title text NOT NULL,
  unit_title text NOT NULL,
  fiscal_year_title text NOT NULL,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  raw_record jsonb NOT NULL CHECK(jsonb_typeof(raw_record)='object'),
  PRIMARY KEY(source_binding,external_id),
  FOREIGN KEY(source_binding,item_ref)
    REFERENCES crm.sepidyar_v1_products(source_binding,external_id),
  FOREIGN KEY(source_binding,warehouse_ref)
    REFERENCES crm.sepidyar_v1_warehouses(source_binding,external_id)
);

CREATE INDEX sepidyar_v1_stock_item_idx ON crm.sepidyar_v1_stock_balances(source_binding,item_ref);
CREATE INDEX sepidyar_v1_stock_warehouse_idx ON crm.sepidyar_v1_stock_balances(source_binding,warehouse_ref);

ALTER TABLE crm.sepidyar_v1_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_stock_balances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_products,crm.sepidyar_v1_warehouses,crm.sepidyar_v1_stock_balances FROM PUBLIC;
COMMIT;
