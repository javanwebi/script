-- Source-only warehouse balances attached to the exact sales document line.
-- These observations are not stock reservations or CRM inventory mutations.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_document_stocks_migration',0));
CREATE TABLE IF NOT EXISTS crm.sepidyar_v1_sales_document_item_stocks (
  source_binding text NOT NULL,
  resource text NOT NULL CHECK(resource IN ('quotations','invoices')),
  document_external_id bigint NOT NULL,
  line_external_id bigint NOT NULL,
  position integer NOT NULL CHECK(position>=0),
  item_stock_summary_id bigint,
  stock_ref bigint,
  item_ref bigint,
  tracing_ref bigint,
  source_order numeric,
  unit_ref bigint,
  input_quantity numeric,
  output_quantity numeric,
  quantity numeric,
  sale_quantity numeric,
  sale_with_reserve_quantity numeric,
  fiscal_year_ref bigint,
  feed_from_closing_operation boolean,
  item_title text,
  item_code text,
  stock_code text,
  stock_title text,
  unit_title text,
  fiscal_year_title text,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  PRIMARY KEY(source_binding,resource,document_external_id,line_external_id,position),
  FOREIGN KEY(source_binding,resource,document_external_id,line_external_id)
    REFERENCES crm.sepidyar_v1_sales_document_items(source_binding,resource,document_external_id,external_id) ON DELETE CASCADE
);
ALTER TABLE crm.sepidyar_v1_sales_document_item_stocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_sales_document_item_stocks FROM PUBLIC;
COMMIT;
