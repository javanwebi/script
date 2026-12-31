-- Inventory, reservation, and stock ledger tables for CRM warehouse operations.
-- All tables are additive and CRM-local. Sepidar/supply data remains read-only.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_inventory_reservation_migration',0));

-- ==================== 1. WAREHOUSE LOCATIONS ====================
-- Physical storage structure: warehouse > zone > aisle > shelf > bin/box
CREATE TABLE IF NOT EXISTS crm.inventory_locations (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  location_code text NOT NULL,
  warehouse_name text NOT NULL,
  zone_name text,
  aisle_name text,
  shelf_name text,
  bin_name text,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_locations_unique_code UNIQUE (source_binding, location_code)
);

CREATE INDEX IF NOT EXISTS inventory_locations_source_binding_idx
  ON crm.inventory_locations(source_binding, is_active);
CREATE INDEX IF NOT EXISTS inventory_locations_code_idx
  ON crm.inventory_locations(location_code);

ALTER TABLE crm.inventory_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.inventory_locations FROM PUBLIC;

-- ==================== 2. STOCK LEDGER (event-sourced inventory truth) ====================
-- Every inventory change is an immutable event. Current quantity is derived by summing.
CREATE TABLE IF NOT EXISTS crm.inventory_stock_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  sku text NOT NULL,
  location_id text,
  warehouse_name text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'receipt','reserve','release','ship','return','adjust','count','transfer_out','transfer_in'
  )),
  quantity_delta numeric NOT NULL,
  quantity_after numeric NOT NULL,
  reference_type text, -- 'receipt','order','shipment','return','adjustment','count','transfer'
  reference_id text,
  actor_user_id text,
  actor_name text,
  reason text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_stock_ledger_sku_idx
  ON crm.inventory_stock_ledger(sku, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_stock_ledger_location_idx
  ON crm.inventory_stock_ledger(location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_stock_ledger_reference_idx
  ON crm.inventory_stock_ledger(reference_type, reference_id);

ALTER TABLE crm.inventory_stock_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.inventory_stock_ledger FROM PUBLIC;

-- ==================== 3. INVENTORY RECEIPTS ====================
-- Physical goods received into warehouse (purchase receipts, not Sepidar financial docs)
CREATE TABLE IF NOT EXISTS crm.inventory_receipts (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  receipt_code text NOT NULL,
  supplier_name text,
  purchase_reference text, -- linked purchase order / invoice reference
  warehouse_name text NOT NULL,
  receipt_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','received','pending_invoice','verified','cancelled')) DEFAULT 'draft',
  received_by_user_id text,
  received_by_name text,
  verified_by_user_id text,
  verified_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_receipts_unique_code UNIQUE (source_binding, receipt_code)
);

CREATE INDEX IF NOT EXISTS inventory_receipts_status_idx
  ON crm.inventory_receipts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_receipts_supplier_idx
  ON crm.inventory_receipts(supplier_name);

ALTER TABLE crm.inventory_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.inventory_receipts FROM PUBLIC;

CREATE TABLE IF NOT EXISTS crm.inventory_receipt_items (
  id text PRIMARY KEY,
  receipt_id text NOT NULL REFERENCES crm.inventory_receipts(id) ON DELETE CASCADE,
  sku text NOT NULL,
  title text NOT NULL,
  unit text NOT NULL DEFAULT 'عدد',
  expected_qty numeric NOT NULL CHECK (expected_qty > 0),
  received_qty numeric NOT NULL CHECK (received_qty >= 0),
  unit_price_rial bigint,
  condition_note text,
  location_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_receipt_items_receipt_idx
  ON crm.inventory_receipt_items(receipt_id);
CREATE INDEX IF NOT EXISTS inventory_receipt_items_sku_idx
  ON crm.inventory_receipt_items(sku);

ALTER TABLE crm.inventory_receipt_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.inventory_receipt_items FROM PUBLIC;

-- ==================== 4. INVENTORY RESERVATIONS ====================
-- Atomic reservations against available stock for orders
CREATE TABLE IF NOT EXISTS crm.inventory_reservations (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  reservation_code text NOT NULL,
  order_id text,
  contact_id text,
  sku text NOT NULL,
  location_id text,
  quantity_reserved numeric NOT NULL CHECK (quantity_reserved > 0),
  status text NOT NULL CHECK (status IN ('active','released','expired','fulfilled')) DEFAULT 'active',
  reserved_by_user_id text,
  reserved_by_name text,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  fulfilled_at timestamptz,
  released_by_user_id text,
  released_at timestamptz,
  release_reason text,
  note text,
  CONSTRAINT inventory_reservations_unique_code UNIQUE (source_binding, reservation_code)
);

CREATE INDEX IF NOT EXISTS inventory_reservations_order_idx
  ON crm.inventory_reservations(order_id);
CREATE INDEX IF NOT EXISTS inventory_reservations_sku_idx
  ON crm.inventory_reservations(sku, status);
CREATE INDEX IF NOT EXISTS inventory_reservations_expires_idx
  ON crm.inventory_reservations(expires_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS inventory_reservations_contact_idx
  ON crm.inventory_reservations(contact_id);

ALTER TABLE crm.inventory_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.inventory_reservations FROM PUBLIC;

CREATE TABLE IF NOT EXISTS crm.inventory_reservation_items (
  id text PRIMARY KEY,
  reservation_id text NOT NULL REFERENCES crm.inventory_reservations(id) ON DELETE CASCADE,
  sku text NOT NULL,
  title text NOT NULL,
  unit text NOT NULL DEFAULT 'عدد',
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_price_rial bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_reservation_items_reservation_idx
  ON crm.inventory_reservation_items(reservation_id);

ALTER TABLE crm.inventory_reservation_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.inventory_reservation_items FROM PUBLIC;

-- ==================== 5. INVENTORY DISCREPANCIES ====================
-- Mismatches between physical count and system records
CREATE TABLE IF NOT EXISTS crm.inventory_discrepancies (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  discrepancy_code text NOT NULL,
  sku text NOT NULL,
  location_id text,
  system_qty numeric NOT NULL,
  physical_qty numeric NOT NULL,
  difference_qty numeric NOT NULL,
  reason_category text NOT NULL CHECK (reason_category IN (
    'data_entry','theft','damage','expired','misplacement','system_error','other'
  )),
  reason_details text NOT NULL,
  reported_by_user_id text,
  reported_by_name text,
  reported_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN ('open','investigating','approved','rejected','resolved')) DEFAULT 'open',
  resolved_by_user_id text,
  resolved_at timestamptz,
  resolution_note text,
  adjustment_ledger_id bigint REFERENCES crm.inventory_stock_ledger(id),
  CONSTRAINT inventory_discrepancies_unique_code UNIQUE (source_binding, discrepancy_code)
);

CREATE INDEX IF NOT EXISTS inventory_discrepancies_status_idx
  ON crm.inventory_discrepancies(status, reported_at DESC);
CREATE INDEX IF NOT EXISTS inventory_discrepancies_sku_idx
  ON crm.inventory_discrepancies(sku);

ALTER TABLE crm.inventory_discrepancies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.inventory_discrepancies FROM PUBLIC;

-- ==================== 6. STOCK COUNT SESSIONS ====================
-- Periodic physical stock counts
CREATE TABLE IF NOT EXISTS crm.stock_count_sessions (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  count_code text NOT NULL,
  warehouse_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('planned','in_progress','completed','cancelled')) DEFAULT 'planned',
  counted_by_user_id text,
  counted_by_name text,
  started_at timestamptz,
  completed_at timestamptz,
  note text,
  CONSTRAINT stock_count_sessions_unique_code UNIQUE (source_binding, count_code)
);

CREATE INDEX IF NOT EXISTS stock_count_sessions_status_idx
  ON crm.stock_count_sessions(status, started_at DESC);

ALTER TABLE crm.stock_count_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.stock_count_sessions FROM PUBLIC;

CREATE TABLE IF NOT EXISTS crm.stock_count_items (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES crm.stock_count_sessions(id) ON DELETE CASCADE,
  sku text NOT NULL,
  title text NOT NULL,
  location_id text,
  system_qty numeric NOT NULL,
  counted_qty numeric NOT NULL,
  difference_qty numeric NOT NULL,
  recount_required boolean NOT NULL DEFAULT false,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stock_count_items_session_idx
  ON crm.stock_count_items(session_id);
CREATE INDEX IF NOT EXISTS stock_count_items_sku_idx
  ON crm.stock_count_items(sku);

ALTER TABLE crm.stock_count_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.stock_count_items FROM PUBLIC;

-- ==================== 7. WAREHOUSE EXIT CHECKS ====================
-- Final control before goods leave the warehouse
CREATE TABLE IF NOT EXISTS crm.warehouse_exit_checks (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  check_code text NOT NULL,
  order_id text,
  shipment_id text,
  checked_by_user_id text,
  checked_by_name text,
  checked_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN ('pending','passed','failed','rework')) DEFAULT 'pending',
  items_checked numeric NOT NULL DEFAULT 0,
  items_passed numeric NOT NULL DEFAULT 0,
  items_failed numeric NOT NULL DEFAULT 0,
  failure_reason text,
  note text,
  CONSTRAINT warehouse_exit_checks_unique_code UNIQUE (source_binding, check_code)
);

CREATE INDEX IF NOT EXISTS warehouse_exit_checks_order_idx
  ON crm.warehouse_exit_checks(order_id);
CREATE INDEX IF NOT EXISTS warehouse_exit_checks_shipment_idx
  ON crm.warehouse_exit_checks(shipment_id);
CREATE INDEX IF NOT EXISTS warehouse_exit_checks_status_idx
  ON crm.warehouse_exit_checks(status, checked_at DESC);

ALTER TABLE crm.warehouse_exit_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.warehouse_exit_checks FROM PUBLIC;

COMMIT;