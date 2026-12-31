-- Order fulfillment tasks and workflow tables for CRM warehouse operations.
-- Additive CRM-local tables only. Sepidar data remains read-only.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_order_fulfillment_migration',0));

-- ==================== 1. ORDER FULFILLMENT TASKS ====================
-- Each order's fulfillment lifecycle, assigned to warehouse staff
CREATE TABLE IF NOT EXISTS crm.order_fulfillment_tasks (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  task_code text NOT NULL,
  order_id text NOT NULL,
  contact_id text,
  assigned_to_user_id text,
  assigned_to_name text,
  status text NOT NULL CHECK (status IN (
    'new','assigned','picking','quality_check','ready_for_shipping','shipped','completed','cancelled'
  )) DEFAULT 'new',
  priority text NOT NULL CHECK (priority IN ('low','normal','high','urgent')) DEFAULT 'normal',
  started_at timestamptz,
  completed_at timestamptz,
  created_by_user_id text,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_fulfillment_tasks_unique_code UNIQUE (source_binding, task_code)
);

CREATE INDEX IF NOT EXISTS order_fulfillment_tasks_order_idx
  ON crm.order_fulfillment_tasks(order_id);
CREATE INDEX IF NOT EXISTS order_fulfillment_tasks_status_idx
  ON crm.order_fulfillment_tasks(status, created_at DESC);
CREATE INDEX IF NOT EXISTS order_fulfillment_tasks_assigned_idx
  ON crm.order_fulfillment_tasks(assigned_to_user_id, status);

ALTER TABLE crm.order_fulfillment_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.order_fulfillment_tasks FROM PUBLIC;

-- ==================== 2. FULFILLMENT TASK ITEMS ====================
-- Per-line-item fulfillment tracking within a task
CREATE TABLE IF NOT EXISTS crm.fulfillment_task_items (
  id text PRIMARY KEY,
  task_id text NOT NULL REFERENCES crm.order_fulfillment_tasks(id) ON DELETE CASCADE,
  order_item_id text,
  sku text NOT NULL,
  title text NOT NULL,
  quantity_requested numeric NOT NULL CHECK (quantity_requested > 0),
  quantity_picked numeric NOT NULL DEFAULT 0 CHECK (quantity_picked >= 0),
  quantity_checked numeric NOT NULL DEFAULT 0 CHECK (quantity_checked >= 0),
  quantity_shipped numeric NOT NULL DEFAULT 0 CHECK (quantity_shipped >= 0),
  location_id text,
  supply_status text NOT NULL CHECK (supply_status IN (
    'needs_check','available','reserved','shortage','needs_procurement','procuring','ready_for_delivery','out_of_stock'
  )) DEFAULT 'needs_check',
  quality_status text NOT NULL CHECK (quality_status IN ('pending','passed','failed','rework')) DEFAULT 'pending',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fulfillment_task_items_task_idx
  ON crm.fulfillment_task_items(task_id);
CREATE INDEX IF NOT EXISTS fulfillment_task_items_sku_idx
  ON crm.fulfillment_task_items(sku);

ALTER TABLE crm.fulfillment_task_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.fulfillment_task_items FROM PUBLIC;

-- ==================== 3. PRODUCT CREATION REQUESTS ====================
-- Requests to define new products (catalog items) - requires management approval
CREATE TABLE IF NOT EXISTS crm.product_creation_requests (
  id text PRIMARY KEY,
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  request_code text NOT NULL,
  proposed_name text NOT NULL,
  brand text,
  specifications text,
  unit text NOT NULL DEFAULT 'عدد',
  category text,
  supplier_name text,
  image_url text,
  reason text NOT NULL,
  requested_by_user_id text,
  requested_by_name text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN (
    'pending_identification','under_review','approved','rejected','created_in_sepidar'
  )) DEFAULT 'pending_identification',
  reviewed_by_user_id text,
  reviewed_by_name text,
  reviewed_at timestamptz,
  sepidar_product_id text,
  sepidar_synced_at timestamptz,
  rejection_reason text,
  note text,
  CONSTRAINT product_creation_requests_unique_code UNIQUE (source_binding, request_code)
);

CREATE INDEX IF NOT EXISTS product_creation_requests_status_idx
  ON crm.product_creation_requests(status, requested_at DESC);
CREATE INDEX IF NOT EXISTS product_creation_requests_requested_idx
  ON crm.product_creation_requests(requested_by_user_id);

ALTER TABLE crm.product_creation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.product_creation_requests FROM PUBLIC;

CREATE TABLE IF NOT EXISTS crm.product_approval_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id text NOT NULL REFERENCES crm.product_creation_requests(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  actor_user_id text,
  actor_name text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS product_approval_history_request_idx
  ON crm.product_approval_history(request_id, created_at DESC);

ALTER TABLE crm.product_approval_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.product_approval_history FROM PUBLIC;

COMMIT;