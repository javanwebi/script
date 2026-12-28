-- Durable, source-owned relational storage for live-verified Sepidyar V1 sales documents.
-- Additive only: does not modify native CRM proformas/invoices or customer-entered records.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_sales_documents_migration',0));

ALTER TABLE crm.sepidyar_v1_sync_config
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_config_resources_check;
ALTER TABLE crm.sepidyar_v1_sync_config
  ADD CONSTRAINT sepidyar_v1_sync_config_resources_check CHECK (
    cardinality(resources) BETWEEN 1 AND 14 AND
    resources <@ ARRAY[
      'customers','products','stockSummary','warehouses','partyPhones','partyAddresses','itemStocks',
      'units','saleTypes','locations','currencies','quotations','invoices','returnedInvoices'
    ]::text[]
  );
ALTER TABLE crm.sepidyar_v1_sync_resource_state
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_resource_state_resource_check;
ALTER TABLE crm.sepidyar_v1_sync_resource_state
  ADD CONSTRAINT sepidyar_v1_sync_resource_state_resource_check CHECK (resource IN (
    'customers','products','stockSummary','warehouses','partyPhones','partyAddresses','itemStocks',
    'units','saleTypes','locations','currencies','quotations','invoices','returnedInvoices'
  ));
ALTER TABLE crm.sepidyar_v1_sync_snapshots
  DROP CONSTRAINT IF EXISTS sepidyar_v1_sync_snapshots_resource_check;
ALTER TABLE crm.sepidyar_v1_sync_snapshots
  ADD CONSTRAINT sepidyar_v1_sync_snapshots_resource_check CHECK (resource IN (
    'customers','products','stockSummary','warehouses','partyPhones','partyAddresses','itemStocks',
    'units','saleTypes','locations','currencies','quotations','invoices','returnedInvoices'
  ));

CREATE TABLE IF NOT EXISTS crm.sepidyar_v1_sales_documents (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  resource text NOT NULL CHECK(resource IN ('quotations','invoices','returnedInvoices')),
  external_id bigint NOT NULL CHECK(external_id>0),
  customer_party_ref bigint NOT NULL CHECK(customer_party_ref>0),
  quotation_ref bigint,
  customer_name text,
  customer_name_en text,
  party_code text,
  document_number text,
  note text,
  sale_type_ref bigint,
  party_address_ref bigint,
  document_date text,
  expiration_date text,
  currency_ref bigint,
  delivery_location_ref bigint,
  price numeric,
  net_price numeric,
  price_in_base_currency numeric,
  discount numeric,
  discount_in_base_currency numeric,
  addition numeric,
  addition_in_base_currency numeric,
  tax numeric,
  tax_in_base_currency numeric,
  duty numeric,
  duty_in_base_currency numeric,
  net_price_in_base_currency numeric,
  rate numeric,
  version numeric,
  creator bigint,
  creation_date text,
  last_modifier bigint,
  last_modification_date text,
  closed boolean,
  fiscal_year_ref bigint,
  receipt_ref bigint,
  payment_ref bigint,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_binding,resource,external_id)
);
CREATE INDEX IF NOT EXISTS sepidyar_v1_sales_documents_customer_idx
  ON crm.sepidyar_v1_sales_documents(source_binding,customer_party_ref,resource,document_date,external_id);

CREATE TABLE IF NOT EXISTS crm.sepidyar_v1_sales_document_items (
  source_binding text NOT NULL,
  resource text NOT NULL,
  document_external_id bigint NOT NULL,
  external_id bigint NOT NULL CHECK(external_id>0),
  row_id numeric,
  item_ref bigint NOT NULL CHECK(item_ref>0),
  tracing_ref bigint,
  stock_ref bigint,
  quantity numeric,
  secondary_quantity numeric,
  fee numeric,
  price numeric,
  price_in_base_currency numeric,
  discount numeric,
  discount_in_base_currency numeric,
  price_info_discount_rate numeric,
  price_info_price_discount numeric,
  price_info_percent_discount numeric,
  aggregate_amount_discount_rate numeric,
  aggregate_amount_price_discount numeric,
  aggregate_amount_percent_discount numeric,
  customer_discount numeric,
  customer_discount_rate numeric,
  addition numeric,
  addition_in_base_currency numeric,
  addition_factor_vat_effective numeric,
  addition_factor_in_base_currency_vat_effective numeric,
  addition_factor_vat_ineffective numeric,
  addition_factor_in_base_currency_vat_ineffective numeric,
  tax numeric,
  tax_in_base_currency numeric,
  duty numeric,
  duty_in_base_currency numeric,
  net_price numeric,
  net_price_in_base_currency numeric,
  rate numeric,
  used_quantity numeric,
  tax_rate numeric,
  quotation_item_ref bigint,
  discount_quotation_item_ref bigint,
  product_pack_ref bigint,
  product_pack_quantity numeric,
  is_aggregate_discount_invoice_item boolean,
  is_ready_for_product_order boolean,
  stock_code text,
  stock_title text,
  default_stock_ref bigint,
  default_stock_code text,
  default_stock_title text,
  unit_title text,
  item_code text,
  item_title text,
  item_type numeric,
  description text,
  description_en text,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  PRIMARY KEY(source_binding,resource,document_external_id,external_id),
  FOREIGN KEY(source_binding,resource,document_external_id)
    REFERENCES crm.sepidyar_v1_sales_documents(source_binding,resource,external_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sepidyar_v1_sales_document_items_item_idx
  ON crm.sepidyar_v1_sales_document_items(source_binding,item_ref,resource);

ALTER TABLE crm.sepidyar_v1_sales_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sales_document_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_sales_documents FROM PUBLIC;
REVOKE ALL ON crm.sepidyar_v1_sales_document_items FROM PUBLIC;
COMMIT;
