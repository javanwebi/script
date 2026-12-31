// Generated from migrations 0019/0020 (inventory and fulfillment tables). Mirrors the PostgreSQL
// columns exactly, so the JSON-era routes and the PostgreSQL service share one record shape.

export interface InventoryDiscrepancyRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  discrepancy_code: string;
  sku: string;
  location_id?: string | null;
  system_qty: number;
  physical_qty: number;
  difference_qty: number;
  reason_category: string;
  reason_details: string;
  reported_by_user_id?: string | null;
  reported_by_name?: string | null;
  reported_at: string;
  status: string;
  resolved_by_user_id?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
  adjustment_ledger_id?: number | null;
}

export interface InventoryLocationRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  location_code: string;
  warehouse_name: string;
  zone_name?: string | null;
  aisle_name?: string | null;
  shelf_name?: string | null;
  bin_name?: string | null;
  description?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventoryReceiptItemRecord {
  id: string;
  receipt_id: string;
  sku: string;
  title: string;
  unit: string;
  expected_qty: number;
  received_qty: number;
  unit_price_rial?: number | null;
  condition_note?: string | null;
  location_id?: string | null;
  created_at: string;
}

export interface InventoryReceiptRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  receipt_code: string;
  supplier_name?: string | null;
  purchase_reference?: string | null;
  warehouse_name: string;
  receipt_date: string;
  status: string;
  received_by_user_id?: string | null;
  received_by_name?: string | null;
  verified_by_user_id?: string | null;
  verified_at?: string | null;
  note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InventoryReservationItemRecord {
  id: string;
  reservation_id: string;
  sku: string;
  title: string;
  unit: string;
  quantity: number;
  unit_price_rial?: number | null;
  created_at: string;
}

export interface InventoryReservationRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  reservation_code: string;
  order_id?: string | null;
  contact_id?: string | null;
  sku: string;
  location_id?: string | null;
  quantity_reserved: number;
  status: string;
  reserved_by_user_id?: string | null;
  reserved_by_name?: string | null;
  reserved_at: string;
  expires_at?: string | null;
  fulfilled_at?: string | null;
  released_by_user_id?: string | null;
  released_at?: string | null;
  release_reason?: string | null;
  note?: string | null;
}

export interface InventoryStockLedgerRecord {
  id: number;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  sku: string;
  location_id?: string | null;
  warehouse_name: string;
  event_type: string;
  quantity_delta: number;
  quantity_after: number;
  reference_type?: string | null;
  reference_id?: string | null;
  actor_user_id?: string | null;
  actor_name?: string | null;
  reason?: string | null;
  note?: string | null;
  created_at: string;
}

export interface OrderFulfillmentTaskRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  task_code: string;
  order_id: string;
  contact_id?: string | null;
  assigned_to_user_id?: string | null;
  assigned_to_name?: string | null;
  status: string;
  priority: string;
  started_at?: string | null;
  completed_at?: string | null;
  created_by_user_id?: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FulfillmentTaskItemRecord {
  id: string;
  task_id: string;
  order_item_id?: string | null;
  sku: string;
  title: string;
  quantity_requested: number;
  quantity_picked: number;
  quantity_checked: number;
  quantity_shipped: number;
  location_id?: string | null;
  supply_status: string;
  quality_status: string;
  note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductCreationRequestRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  request_code: string;
  proposed_name: string;
  brand?: string | null;
  specifications?: string | null;
  unit: string;
  category?: string | null;
  supplier_name?: string | null;
  image_url?: string | null;
  reason: string;
  requested_by_user_id?: string | null;
  requested_by_name?: string | null;
  requested_at: string;
  status: string;
  reviewed_by_user_id?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  sepidar_product_id?: string | null;
  sepidar_synced_at?: string | null;
  rejection_reason?: string | null;
  note?: string | null;
}

export interface ProductApprovalHistoryRecord {
  id: number;
  request_id: string;
  from_status?: string | null;
  to_status: string;
  actor_user_id?: string | null;
  actor_name?: string | null;
  reason?: string | null;
  created_at: string;
}

export interface StockCountSessionRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  count_code: string;
  warehouse_name: string;
  status: string;
  counted_by_user_id?: string | null;
  counted_by_name?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  note?: string | null;
}

export interface StockCountItemRecord {
  id: string;
  session_id: string;
  sku: string;
  title: string;
  location_id?: string | null;
  system_qty: number;
  counted_qty: number;
  difference_qty: number;
  recount_required: boolean;
  note?: string | null;
  created_at: string;
}

export interface WarehouseExitCheckRecord {
  id: string;
  source_binding?: string; // NOT NULL in PostgreSQL; the JSON-era router does not set it
  check_code: string;
  order_id?: string | null;
  shipment_id?: string | null;
  checked_by_user_id?: string | null;
  checked_by_name?: string | null;
  checked_at: string;
  status: string;
  items_checked: number;
  items_passed: number;
  items_failed: number;
  failure_reason?: string | null;
  note?: string | null;
}

// JSON-era collections used by the unmounted inventory router. They are not part of the shared
// CrmDatabase snapshot; the router reads and writes them through a typed accessor.
export interface InventoryCollections {
  inventoryLocations: InventoryLocationRecord[];
  inventoryStockLedger: InventoryStockLedgerRecord[];
  inventoryReceipts: InventoryReceiptRecord[];
  inventoryReceiptItems: InventoryReceiptItemRecord[];
  inventoryReservations: InventoryReservationRecord[];
  inventoryReservationItems: InventoryReservationItemRecord[];
  inventoryDiscrepancies: InventoryDiscrepancyRecord[];
  orderFulfillmentTasks: OrderFulfillmentTaskRecord[];
  fulfillmentTaskItems: FulfillmentTaskItemRecord[];
  productCreationRequests: ProductCreationRequestRecord[];
  productApprovalHistory: ProductApprovalHistoryRecord[];
  stockCountSessions: StockCountSessionRecord[];
  stockCountItems: StockCountItemRecord[];
  warehouseExitChecks: WarehouseExitCheckRecord[];
}
