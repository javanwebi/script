// PostgreSQL-native warehouse and order-fulfillment operations: locations, stock ledger, receipts,
// discrepancies, fulfillment tasks and items, product creation requests, and warehouse exit
// (final) controls. Every function runs on the caller's transaction client. No JSON snapshot is
// read or written here.
//
// Concurrency rules:
//  - Stock-changing writes take the same per-SKU transaction advisory lock as the reservation
//    service (`inventory:<binding>:<sku>`), so receipts, adjustments, counts and reservations for
//    one SKU are serialized.
//  - quantity_after and system quantities are computed in SQL under that lock, never from a read
//    taken before the lock.
//  - An adjustment may not drop physical stock below active reservations.
//  - Status transitions lock the row (SELECT ... FOR UPDATE) and validate against the locked value.
//  - Exit checks derive item counts from shipment lines and the verdict on the server.

import type { SqlClient } from '../../server/db/connection.ts';
import { CRM_NATIVE_INVENTORY_BINDING, validateSku } from './inventoryReservationService.ts';

export class WarehouseError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) {
    super(message);
  }
}

export const DISCREPANCY_REASONS = ['data_entry', 'theft', 'damage', 'expired', 'misplacement', 'system_error', 'other'] as const;
const FULFILLMENT_TRANSITIONS: Record<string, string[]> = {
  new: ['assigned', 'cancelled'],
  assigned: ['picking', 'cancelled'],
  picking: ['quality_check', 'cancelled'],
  quality_check: ['ready_for_shipping', 'cancelled'],
  ready_for_shipping: ['shipped', 'cancelled'],
  shipped: ['completed'],
  completed: [],
  cancelled: [],
};
const PRODUCT_TRANSITIONS: Record<string, string[]> = {
  pending_identification: ['under_review', 'rejected'],
  under_review: ['approved', 'rejected', 'pending_identification'],
  approved: ['created_in_sepidar', 'rejected'],
  rejected: ['under_review'],
  created_in_sepidar: [],
};
const FULFILLMENT_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const SUPPLY_STATUSES = ['needs_check', 'available', 'reserved', 'shortage', 'needs_procurement', 'procuring', 'ready_for_delivery', 'out_of_stock'];
const QUALITY_STATUSES = ['pending', 'passed', 'failed', 'rework'];

// Codes are operator-entered and may be Persian. Any non-blank string up to 64 characters is accepted.
function requireCode(value: unknown, message: string): string {
  const text = String(value ?? '').trim();
  if (!text || text.length > 64) throw new WarehouseError('INVALID_CODE', message, 422);
  return text;
}

function requireText(value: unknown, code: string, message: string): string {
  const text = String(value ?? '').trim();
  if (!text) throw new WarehouseError(code, message, 422);
  return text;
}

// Quantities: non-negative decimal with up to 3 fractional digits.
function decimalText(value: unknown, allowZero: boolean): string {
  const text = String(value ?? '').trim();
  if (!/^-?\d{1,12}(\.\d{1,3})?$/.test(text)) throw new WarehouseError('INVALID_QUANTITY', 'مقدار عددی نامعتبر است.', 422);
  const n = Number(text);
  if (!allowZero && n === 0) throw new WarehouseError('INVALID_QUANTITY', 'مقدار باید غیرصفر باشد.', 422);
  return text;
}

function uniqueViolation(error: unknown): boolean {
  return Boolean(error) && typeof error === 'object' && (error as { code?: string }).code === '23505';
}

async function lockSku(client: SqlClient, sku: string) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`inventory:${CRM_NATIVE_INVENTORY_BINDING}:${sku}`]);
}

// Physical stock for one SKU (all locations) and the active unexpired reservations for it.
async function physicalAndReserved(client: SqlClient, sku: string) {
  const r = await client.query<{ physical: string; reserved: string }>(
    `SELECT
       COALESCE((SELECT SUM(quantity_delta) FROM crm.inventory_stock_ledger
                  WHERE source_binding = $1 AND sku = $2), 0)::text AS physical,
       COALESCE((SELECT SUM(quantity_reserved) FROM crm.inventory_reservations
                  WHERE source_binding = $1 AND sku = $2 AND status = 'active'
                    AND (expires_at IS NULL OR expires_at > now())), 0)::text AS reserved`,
    [CRM_NATIVE_INVENTORY_BINDING, sku]
  );
  return { physical: r.rows[0].physical, reserved: r.rows[0].reserved };
}

// Stock-ledger rows are written with `quantity_after` computed here, under the SKU lock.
async function insertLedger(client: SqlClient, row: {
  sku: string; locationId: string | null; warehouseName: string; eventType: string; delta: string;
  referenceType: string | null; referenceId: string | null; actorUserId: string | null; actorName: string | null;
  reason: string | null; note: string | null;
}) {
  const r = await client.query(
    `INSERT INTO crm.inventory_stock_ledger(source_binding, sku, location_id, warehouse_name, event_type,
        quantity_delta, quantity_after, reference_type, reference_id, actor_user_id, actor_name, reason, note)
     SELECT $1, $2, $3, $4, $5, $6::numeric,
            (COALESCE((SELECT SUM(quantity_delta) FROM crm.inventory_stock_ledger WHERE source_binding = $1 AND sku = $2), 0) + $6::numeric),
            $7, $8, $9, $10, $11, $12
     RETURNING id, sku, location_id, warehouse_name, event_type, quantity_delta, quantity_after, reference_type,
               reference_id, actor_user_id, actor_name, reason, note, created_at`,
    [CRM_NATIVE_INVENTORY_BINDING, row.sku, row.locationId, row.warehouseName, row.eventType, row.delta,
      row.referenceType, row.referenceId, row.actorUserId, row.actorName, row.reason, row.note]
  );
  return numericLedger(r.rows[0]);
}

// PostgreSQL returns numeric and bigint columns as strings. The API contract uses JSON numbers.
function numbers<T extends Record<string, any>>(row: T, keys: readonly string[]): T {
  const out: Record<string, any> = { ...row };
  for (const key of keys) if (out[key] !== null && out[key] !== undefined) out[key] = Number(out[key]);
  return out as T;
}
const DISCREPANCY_NUMBERS = ['system_qty', 'physical_qty', 'difference_qty'] as const;
const ITEM_NUMBERS = ['quantity_requested', 'quantity_picked', 'quantity_checked', 'quantity_shipped'] as const;
const RECEIPT_ITEM_NUMBERS = ['expected_qty', 'received_qty', 'unit_price_rial'] as const;
const EXIT_NUMBERS = ['items_checked', 'items_passed', 'items_failed'] as const;

function numericLedger(row: any) {
  return { ...row, id: Number(row.id), quantity_delta: Number(row.quantity_delta), quantity_after: Number(row.quantity_after) };
}

// ---------- Locations ----------

export async function listLocations(client: SqlClient) {
  const r = await client.query(
    `SELECT id, location_code, warehouse_name, zone_name, aisle_name, shelf_name, bin_name, description, is_active, created_at, updated_at
       FROM crm.inventory_locations WHERE source_binding = $1 AND is_active ORDER BY location_code`,
    [CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows;
}

export async function createLocation(client: SqlClient, input: {
  id: string; locationCode: string; warehouseName: string; zoneName?: string | null; aisleName?: string | null;
  shelfName?: string | null; binName?: string | null; description?: string | null;
}) {
  const code = requireCode(input.locationCode, 'کد مکان نامعتبر است.');
  const warehouse = requireText(input.warehouseName, 'INVALID_WAREHOUSE', 'کد مکان و نام انبار الزامی است.');
  try {
    const r = await client.query(
      `INSERT INTO crm.inventory_locations(id, source_binding, location_code, warehouse_name, zone_name, aisle_name, shelf_name, bin_name, description, is_active)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,true)
       RETURNING id, location_code, warehouse_name, zone_name, aisle_name, shelf_name, bin_name, description, is_active, created_at, updated_at`,
      [input.id, CRM_NATIVE_INVENTORY_BINDING, code, warehouse, input.zoneName ?? null, input.aisleName ?? null,
        input.shelfName ?? null, input.binName ?? null, input.description ?? null]
    );
    return r.rows[0];
  } catch (error) {
    if (uniqueViolation(error)) throw new WarehouseError('LOCATION_DUPLICATE', 'کد مکان قبلاً ثبت شده است.', 409);
    throw error;
  }
}

// ---------- Stock ledger ----------

export async function listLedger(client: SqlClient, sku: string | null, limit: number) {
  const r = await client.query(
    `SELECT id, sku, location_id, warehouse_name, event_type, quantity_delta, quantity_after, reference_type,
            reference_id, actor_user_id, actor_name, reason, note, created_at
       FROM crm.inventory_stock_ledger
      WHERE source_binding = $1 AND ($2::text IS NULL OR sku = $2)
      ORDER BY created_at DESC, id DESC LIMIT $3`,
    [CRM_NATIVE_INVENTORY_BINDING, sku, Math.min(Math.max(limit, 1), 500)]
  );
  return r.rows.map(numericLedger);
}

export async function adjustStock(client: SqlClient, input: {
  sku: string; quantityDelta: unknown; locationId?: string | null; warehouseName?: string | null;
  reason: string; note?: string | null; actorUserId: string; actorName: string;
  referenceType?: string | null; referenceId?: string | null;
}) {
  const sku = validateSku(input.sku);
  const delta = decimalText(input.quantityDelta, false);
  const reason = requireText(input.reason, 'REASON_REQUIRED', 'علت تعدیل موجودی الزامی است.');
  await lockSku(client, sku);
  const { physical, reserved } = await physicalAndReserved(client, sku);
  if (Number(physical) + Number(delta) < Number(reserved)) {
    throw new WarehouseError('ADJUSTMENT_BELOW_RESERVATIONS',
      `تعدیل موجودی نمی‌تواند موجودی فیزیکی را کمتر از رزروهای فعال (${reserved}) کند.`, 409);
  }
  return insertLedger(client, {
    sku, locationId: input.locationId ?? null, warehouseName: input.warehouseName || 'انبار مرکزی',
    eventType: 'adjust', delta, referenceType: input.referenceType ?? 'adjustment', referenceId: input.referenceId ?? null,
    actorUserId: input.actorUserId, actorName: input.actorName, reason, note: input.note ?? null,
  });
}

// ---------- Receipts ----------

export async function listReceipts(client: SqlClient) {
  const r = await client.query(
    `SELECT r.id, r.receipt_code, r.supplier_name, r.purchase_reference, r.warehouse_name, r.receipt_date, r.status,
            r.received_by_name, r.note, r.created_at, r.updated_at
       FROM crm.inventory_receipts r
      WHERE r.source_binding = $1 ORDER BY r.created_at DESC LIMIT 200`,
    [CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows;
}

export async function createReceipt(client: SqlClient, input: {
  id: string; receiptCode: string; supplierName?: string | null; purchaseReference?: string | null;
  warehouseName: string; receiptDate?: string | null; note?: string | null; actorUserId: string; actorName: string;
  items: { itemId: string; sku: unknown; title?: string | null; unit?: string | null; expectedQty?: unknown;
    receivedQty: unknown; unitPriceRial?: number | null; conditionNote?: string | null; locationId?: string | null }[];
}) {
  const code = requireCode(input.receiptCode, 'شماره رسید نامعتبر است.');
  const warehouse = requireText(input.warehouseName, 'INVALID_WAREHOUSE', 'نام انبار الزامی است.');
  if (!input.items.length) throw new WarehouseError('ITEMS_REQUIRED', 'رسید باید حداقل یک قلم داشته باشد.', 422);
  const receiptDate = input.receiptDate || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(receiptDate)) throw new WarehouseError('INVALID_DATE', 'تاریخ رسید باید به صورت YYYY-MM-DD باشد.', 422);
  const items = input.items.map((item) => {
    const received = decimalText(item.receivedQty, false);
    if (Number(received) < 0) throw new WarehouseError('INVALID_QUANTITY', 'تعداد دریافتی باید مثبت باشد.', 422);
    return {
      ...item,
      sku: validateSku(String(item.sku ?? '')),
      receivedQty: received,
      expectedQty: decimalText(item.expectedQty ?? 0, true),
    };
  });
  try {
    await client.query(
      `INSERT INTO crm.inventory_receipts(id, source_binding, receipt_code, supplier_name, purchase_reference, warehouse_name,
          receipt_date, status, received_by_user_id, received_by_name, note)
       VALUES($1,$2,$3,$4,$5,$6,$7::date,'received',$8,$9,$10)`,
      [input.id, CRM_NATIVE_INVENTORY_BINDING, code, input.supplierName ?? null, input.purchaseReference ?? null,
        warehouse, receiptDate, input.actorUserId, input.actorName, input.note ?? null]
    );
  } catch (error) {
    if (uniqueViolation(error)) throw new WarehouseError('RECEIPT_DUPLICATE', 'شماره رسید قبلاً ثبت شده است.', 409);
    throw error;
  }
  // Lock every SKU in one stable order so concurrent receipts cannot deadlock.
  for (const sku of [...new Set(items.map((i) => i.sku))].sort()) await lockSku(client, sku);
  for (const item of items) {
    await client.query(
      `INSERT INTO crm.inventory_receipt_items(id, receipt_id, sku, title, unit, expected_qty, received_qty, unit_price_rial, condition_note, location_id)
       VALUES($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8,$9,$10)`,
      [item.itemId, input.id, item.sku, String(item.title ?? item.sku), item.unit || 'عدد', item.expectedQty,
        item.receivedQty, item.unitPriceRial ?? null, item.conditionNote ?? null, item.locationId ?? null]
    );
    await insertLedger(client, {
      sku: item.sku, locationId: item.locationId ?? null, warehouseName: warehouse, eventType: 'receipt',
      delta: item.receivedQty, referenceType: 'receipt', referenceId: input.id, actorUserId: input.actorUserId,
      actorName: input.actorName, reason: 'دریافت کالا به انبار', note: input.note ?? null,
    });
  }
  const header = await client.query(
    `SELECT id, receipt_code, supplier_name, purchase_reference, warehouse_name, receipt_date, status,
            received_by_name, note, created_at, updated_at FROM crm.inventory_receipts WHERE id = $1`, [input.id]);
  const lines = await client.query(
    `SELECT id, receipt_id, sku, title, unit, expected_qty, received_qty, unit_price_rial, condition_note, location_id, created_at
       FROM crm.inventory_receipt_items WHERE receipt_id = $1 ORDER BY created_at, id`, [input.id]);
  return { receipt: header.rows[0], items: lines.rows.map((row) => numbers(row, RECEIPT_ITEM_NUMBERS)) };
}

// ---------- Discrepancies ----------

export async function listDiscrepancies(client: SqlClient) {
  const r = await client.query(
    `SELECT id, discrepancy_code, sku, location_id, system_qty, physical_qty, difference_qty, reason_category,
            reason_details, reported_by_name, reported_at, status
       FROM crm.inventory_discrepancies WHERE source_binding = $1 ORDER BY reported_at DESC LIMIT 200`,
    [CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows.map((row) => numbers(row, DISCREPANCY_NUMBERS));
}

export async function createDiscrepancy(client: SqlClient, input: {
  id: string; discrepancyCode: string; sku: string; locationId?: string | null; physicalQty: unknown;
  systemQty?: unknown; reasonCategory: string; reasonDetails: string; reporterUserId: string; reporterName: string;
}) {
  const code = requireCode(input.discrepancyCode, 'کد مغایرت نامعتبر است.');
  const sku = validateSku(input.sku);
  if (!(DISCREPANCY_REASONS as readonly string[]).includes(input.reasonCategory)) {
    throw new WarehouseError('INVALID_REASON', 'علت مغایرت نامعتبر است.', 422);
  }
  const details = requireText(input.reasonDetails, 'REASON_REQUIRED', 'شرح مغایرت الزامی است.');
  const physical = decimalText(input.physicalQty, true);
  if (Number(physical) < 0) throw new WarehouseError('INVALID_QUANTITY', 'موجودی فیزیکی نامنفی است.', 422);
  await lockSku(client, sku);
  // The system quantity is always derived here. A client-supplied value is accepted only when it
  // matches; a stale value is rejected rather than trusted.
  const { physical: systemText } = await physicalAndReserved(client, sku);
  if (input.systemQty !== undefined && input.systemQty !== null && input.systemQty !== '') {
    if (Number(decimalText(input.systemQty, true)) !== Number(systemText)) {
      throw new WarehouseError('DISCREPANCY_SYSTEM_QTY_MISMATCH',
        'موجودی سیستم تغییر کرده است. مغایرت را با موجودی فعلی ثبت کنید.', 409);
    }
  }
  const difference = Number(physical) - Number(systemText);
  if (difference === 0) throw new WarehouseError('NO_DIFFERENCE', 'اختلافی بین موجودی سیستم و فیزیکی وجود ندارد.', 409);
  try {
    const r = await client.query(
      `INSERT INTO crm.inventory_discrepancies(id, source_binding, discrepancy_code, sku, location_id, system_qty, physical_qty,
          difference_qty, reason_category, reason_details, reported_by_user_id, reported_by_name, status)
       VALUES($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8::numeric,$9,$10,$11,$12,'open')
       RETURNING id, discrepancy_code, sku, location_id, system_qty, physical_qty, difference_qty, reason_category,
                 reason_details, reported_by_name, reported_at, status`,
      [input.id, CRM_NATIVE_INVENTORY_BINDING, code, sku, input.locationId ?? null, systemText, physical,
        String(difference), input.reasonCategory, details, input.reporterUserId, input.reporterName]
    );
    return numbers(r.rows[0], DISCREPANCY_NUMBERS);
  } catch (error) {
    if (uniqueViolation(error)) throw new WarehouseError('DISCREPANCY_DUPLICATE', 'کد مغایرت قبلاً ثبت شده است.', 409);
    throw error;
  }
}

// ---------- Fulfillment tasks ----------

export async function listFulfillmentTasks(client: SqlClient) {
  const r = await client.query(
    `SELECT id, task_code, order_id, contact_id, assigned_to_name, status, priority, started_at, completed_at,
            created_by_name, created_at, updated_at
       FROM crm.order_fulfillment_tasks WHERE source_binding = $1 ORDER BY created_at DESC LIMIT 500`,
    [CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows;
}

export async function createFulfillmentTask(client: SqlClient, input: {
  id: string; taskCode: string; orderId: string; contactId?: string | null; assignedToName?: string | null;
  priority?: string | null; actorUserId: string; actorName: string;
}) {
  const code = requireCode(input.taskCode, 'کد کار نامعتبر است.');
  const orderId = requireText(input.orderId, 'INVALID_ORDER', 'شماره سفارش الزامی است.');
  const priority = input.priority || 'normal';
  if (!FULFILLMENT_PRIORITIES.includes(priority)) throw new WarehouseError('INVALID_PRIORITY', 'اولویت نامعتبر است.', 422);
  const order = await client.query(`SELECT id FROM crm.orders WHERE id = $1`, [orderId]);
  if (!order.rows[0]) throw new WarehouseError('ORDER_NOT_FOUND', 'سفارش یافت نشد.', 404);
  try {
    const r = await client.query(
      `INSERT INTO crm.order_fulfillment_tasks(id, source_binding, task_code, order_id, contact_id, assigned_to_name, status,
          priority, created_by_user_id, created_by_name)
       VALUES($1,$2,$3,$4,$5,$6,'new',$7,$8,$9)
       RETURNING id, task_code, order_id, contact_id, assigned_to_name, status, priority, started_at, completed_at,
                 created_by_name, created_at, updated_at`,
      [input.id, CRM_NATIVE_INVENTORY_BINDING, code, orderId, input.contactId ?? null, input.assignedToName ?? null,
        priority, input.actorUserId, input.actorName]
    );
    return r.rows[0];
  } catch (error) {
    if (uniqueViolation(error)) throw new WarehouseError('TASK_DUPLICATE', 'کد کار قبلاً ثبت شده است.', 409);
    throw error;
  }
}

export async function updateFulfillmentTask(client: SqlClient, id: string, patch: {
  status?: string; assignedToName?: string; priority?: string; startedAt?: string; completedAt?: string;
}) {
  const locked = await client.query<{ status: string }>(
    `SELECT status FROM crm.order_fulfillment_tasks WHERE id = $1 AND source_binding = $2 FOR UPDATE`,
    [id, CRM_NATIVE_INVENTORY_BINDING]
  );
  const current = locked.rows[0];
  if (!current) throw new WarehouseError('TASK_NOT_FOUND', 'کار تکمیل سفارش یافت نشد.', 404);
  if (patch.status && patch.status !== current.status && !(FULFILLMENT_TRANSITIONS[current.status] || []).includes(patch.status)) {
    throw new WarehouseError('INVALID_TRANSITION', `تغییر وضعیت از «${current.status}» به «${patch.status}» مجاز نیست.`, 409);
  }
  if (patch.priority && !FULFILLMENT_PRIORITIES.includes(patch.priority)) {
    throw new WarehouseError('INVALID_PRIORITY', 'اولویت نامعتبر است.', 422);
  }
  const r = await client.query(
    `UPDATE crm.order_fulfillment_tasks
        SET status = COALESCE($2, status),
            assigned_to_name = COALESCE($3, assigned_to_name),
            priority = COALESCE($4, priority),
            started_at = COALESCE($5::timestamptz, started_at),
            completed_at = COALESCE($6::timestamptz, completed_at),
            updated_at = now()
      WHERE id = $1
      RETURNING id, task_code, order_id, contact_id, assigned_to_name, status, priority, started_at, completed_at,
                created_by_name, created_at, updated_at`,
    [id, patch.status ?? null, patch.assignedToName ?? null, patch.priority ?? null, patch.startedAt ?? null, patch.completedAt ?? null]
  );
  return r.rows[0];
}

export async function listFulfillmentItems(client: SqlClient, taskId: string) {
  const r = await client.query(
    `SELECT i.id, i.task_id, i.order_item_id, i.sku, i.title, i.quantity_requested, i.quantity_picked, i.quantity_checked,
            i.quantity_shipped, i.location_id, i.supply_status, i.quality_status, i.note, i.updated_at
       FROM crm.fulfillment_task_items i
       JOIN crm.order_fulfillment_tasks t ON t.id = i.task_id
      WHERE i.task_id = $1 AND t.source_binding = $2 ORDER BY i.created_at, i.id`,
    [taskId, CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows.map((row) => numbers(row, ITEM_NUMBERS));
}

export async function updateFulfillmentItem(client: SqlClient, taskId: string, itemId: string, patch: {
  quantityPicked?: unknown; quantityChecked?: unknown; quantityShipped?: unknown;
  supplyStatus?: string; qualityStatus?: string; note?: string;
}) {
  const current = await client.query<{ quantity_requested: string; quantity_picked: string; quantity_checked: string; quantity_shipped: string }>(
    `SELECT i.quantity_requested::text, i.quantity_picked::text, i.quantity_checked::text, i.quantity_shipped::text
       FROM crm.fulfillment_task_items i
       JOIN crm.order_fulfillment_tasks t ON t.id = i.task_id
      WHERE i.id = $1 AND i.task_id = $2 AND t.source_binding = $3 FOR UPDATE OF i`,
    [itemId, taskId, CRM_NATIVE_INVENTORY_BINDING]
  );
  const row = current.rows[0];
  if (!row) throw new WarehouseError('ITEM_NOT_FOUND', 'قلم کار یافت نشد.', 404);
  if (patch.supplyStatus && !SUPPLY_STATUSES.includes(patch.supplyStatus)) throw new WarehouseError('INVALID_STATUS', 'وضعیت تأمین نامعتبر است.', 422);
  if (patch.qualityStatus && !QUALITY_STATUSES.includes(patch.qualityStatus)) throw new WarehouseError('INVALID_STATUS', 'وضعیت کیفی نامعتبر است.', 422);
  const picked = patch.quantityPicked !== undefined ? decimalText(patch.quantityPicked, true) : null;
  const checked = patch.quantityChecked !== undefined ? decimalText(patch.quantityChecked, true) : null;
  const shipped = patch.quantityShipped !== undefined ? decimalText(patch.quantityShipped, true) : null;
  const requested = Number(row.quantity_requested);
  // Quantities may not exceed what was requested, and shipped may not exceed checked.
  for (const [label, value] of [['picked', picked], ['checked', checked], ['shipped', shipped]] as const) {
    if (value !== null && (Number(value) < 0 || Number(value) > requested)) {
      throw new WarehouseError('QUANTITY_EXCEEDED', `تعداد ${label} نباید از تعداد درخواستی بیشتر یا منفی باشد.`, 409);
    }
  }
  const finalChecked = checked !== null ? Number(checked) : Number(row.quantity_checked);
  const finalShipped = shipped !== null ? Number(shipped) : Number(row.quantity_shipped);
  if (finalShipped > finalChecked) throw new WarehouseError('SHIPPED_EXCEEDS_CHECKED', 'تعداد ارسالی نمی‌تواند از تعداد بررسی‌شده بیشتر باشد.', 409);
  const r = await client.query(
    `UPDATE crm.fulfillment_task_items
        SET quantity_picked = COALESCE($2::numeric, quantity_picked),
            quantity_checked = COALESCE($3::numeric, quantity_checked),
            quantity_shipped = COALESCE($4::numeric, quantity_shipped),
            supply_status = COALESCE($5, supply_status),
            quality_status = COALESCE($6, quality_status),
            note = COALESCE($7, note),
            updated_at = now()
      WHERE id = $1
      RETURNING id, task_id, order_item_id, sku, title, quantity_requested, quantity_picked, quantity_checked,
                quantity_shipped, location_id, supply_status, quality_status, note, updated_at`,
    [itemId, picked, checked, shipped, patch.supplyStatus ?? null, patch.qualityStatus ?? null, patch.note || null]
  );
  return numbers(r.rows[0], ITEM_NUMBERS);
}

// ---------- Product creation requests ----------

export async function listProductRequests(client: SqlClient) {
  const r = await client.query(
    `SELECT id, request_code, proposed_name, brand, specifications, unit, category, supplier_name, image_url, reason,
            requested_by_name, requested_at, status, reviewed_by_name, reviewed_at, sepidar_product_id, sepidar_synced_at,
            rejection_reason, note
       FROM crm.product_creation_requests WHERE source_binding = $1 ORDER BY requested_at DESC LIMIT 500`,
    [CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows;
}

export async function createProductRequest(client: SqlClient, input: {
  id: string; requestCode: string; proposedName: string; brand?: string | null; specifications?: string | null;
  unit?: string | null; category?: string | null; supplierName?: string | null; imageUrl?: string | null;
  reason: string; actorUserId: string; actorName: string;
}) {
  const code = requireCode(input.requestCode, 'کد درخواست نامعتبر است.');
  const name = requireText(input.proposedName, 'INVALID_NAME', 'نام پیشنهادی الزامی است.');
  const reason = requireText(input.reason, 'REASON_REQUIRED', 'دلیل درخواست الزامی است.');
  const duplicate = await client.query(
    `SELECT 1 FROM crm.product_creation_requests WHERE source_binding = $1 AND proposed_name = $2 LIMIT 1`,
    [CRM_NATIVE_INVENTORY_BINDING, name]
  );
  if (duplicate.rows[0]) throw new WarehouseError('PRODUCT_REQUEST_DUPLICATE', 'یک درخواست با این نام قبلاً ثبت شده است.', 409);
  try {
    const r = await client.query(
      `INSERT INTO crm.product_creation_requests(id, source_binding, request_code, proposed_name, brand, specifications, unit,
          category, supplier_name, image_url, reason, requested_by_user_id, requested_by_name, status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending_identification')
       RETURNING id, request_code, proposed_name, brand, specifications, unit, category, supplier_name, image_url, reason,
                 requested_by_name, requested_at, status`,
      [input.id, CRM_NATIVE_INVENTORY_BINDING, code, name, input.brand ?? null, input.specifications ?? null,
        input.unit || 'عدد', input.category ?? null, input.supplierName ?? null, input.imageUrl ?? null, reason,
        input.actorUserId, input.actorName]
    );
    return r.rows[0];
  } catch (error) {
    if (uniqueViolation(error)) throw new WarehouseError('PRODUCT_REQUEST_DUPLICATE', 'کد درخواست قبلاً ثبت شده است.', 409);
    throw error;
  }
}

export async function updateProductRequest(client: SqlClient, id: string, patch: {
  status?: string; reviewedByName?: string; rejectionReason?: string; sepidarProductId?: string; note?: string;
  actorUserId: string; actorName: string;
}) {
  const locked = await client.query<{ status: string }>(
    `SELECT status FROM crm.product_creation_requests WHERE id = $1 AND source_binding = $2 FOR UPDATE`,
    [id, CRM_NATIVE_INVENTORY_BINDING]
  );
  const current = locked.rows[0];
  if (!current) throw new WarehouseError('PRODUCT_REQUEST_NOT_FOUND', 'درخواست تعریف کالا یافت نشد.', 404);
  if (patch.status && patch.status !== current.status && !(PRODUCT_TRANSITIONS[current.status] || []).includes(patch.status)) {
    throw new WarehouseError('INVALID_TRANSITION', `تغییر وضعیت از «${current.status}» به «${patch.status}» مجاز نیست.`, 409);
  }
  const r = await client.query(
    `UPDATE crm.product_creation_requests
        SET status = COALESCE($2, status),
            reviewed_by_name = COALESCE($3, reviewed_by_name),
            rejection_reason = COALESCE($4, rejection_reason),
            sepidar_product_id = COALESCE($5, sepidar_product_id),
            note = COALESCE($6, note),
            reviewed_at = CASE WHEN $2 IN ('approved','rejected') THEN now() ELSE reviewed_at END,
            sepidar_synced_at = CASE WHEN $2 = 'created_in_sepidar' THEN now() ELSE sepidar_synced_at END
      WHERE id = $1
      RETURNING id, request_code, proposed_name, brand, specifications, unit, category, supplier_name, image_url, reason,
                requested_by_name, requested_at, status, reviewed_by_name, reviewed_at, sepidar_product_id, sepidar_synced_at,
                rejection_reason, note`,
    [id, patch.status ?? null, patch.reviewedByName ?? null, patch.rejectionReason ?? null, patch.sepidarProductId ?? null, patch.note ?? null]
  );
  await client.query(
    `INSERT INTO crm.product_approval_history(request_id, from_status, to_status, actor_user_id, actor_name, reason)
     VALUES($1,$2,$3,$4,$5,$6)`,
    [id, current.status, patch.status || current.status, patch.actorUserId, patch.actorName,
      patch.rejectionReason || patch.note || null]
  );
  return r.rows[0];
}

// ---------- Warehouse exit (final) controls ----------

export async function listExitChecks(client: SqlClient) {
  const r = await client.query(
    `SELECT id, check_code, order_id, shipment_id, checked_by_name, checked_at, status, items_checked, items_passed, items_failed, failure_reason, note
       FROM crm.warehouse_exit_checks WHERE source_binding = $1 ORDER BY checked_at DESC LIMIT 200`,
    [CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows.map((row) => numbers(row, EXIT_NUMBERS));
}

// True only when the most recent final control of the shipment passed.
export async function latestExitCheckPassed(client: SqlClient, shipmentId: string): Promise<boolean> {
  const r = await client.query<{ status: string }>(
    `SELECT status FROM crm.warehouse_exit_checks
      WHERE source_binding = $1 AND shipment_id = $2
      ORDER BY checked_at DESC, id DESC LIMIT 1`,
    [CRM_NATIVE_INVENTORY_BINDING, shipmentId]
  );
  return r.rows[0]?.status === 'passed';
}

export async function createExitCheck(client: SqlClient, input: {
  id: string; checkCode: string; orderId: string; shipmentId: string; passedLines: unknown; failedLines: unknown;
  failureReason?: string | null; note?: string | null; checkerUserId: string; checkerName: string;
}) {
  const code = requireCode(input.checkCode, 'کد بررسی نامعتبر است.');
  const passedLines = Number(input.passedLines);
  const failedLines = Number(input.failedLines);
  if (!Number.isSafeInteger(passedLines) || !Number.isSafeInteger(failedLines) || passedLines < 0 || failedLines < 0) {
    throw new WarehouseError('INVALID_COUNT', 'تعداد اقلام باید عدد صحیح نامنفی باشد.', 422);
  }
  // Lock the shipment row so the verdict and the closed-shipment check are decided in one step.
  const shipment = await client.query<{ order_id: string; status: string }>(
    `SELECT order_id, status FROM crm.shipments WHERE id = $1 FOR UPDATE`, [input.shipmentId]
  );
  const row = shipment.rows[0];
  if (!row) throw new WarehouseError('SHIPMENT_NOT_FOUND', 'مرسوله یافت نشد.', 404);
  if (row.order_id !== input.orderId) {
    throw new WarehouseError('EXIT_CHECK_SHIPMENT_MISMATCH', 'مرسوله متعلق به این سفارش نیست.', 409);
  }
  if (row.status === 'cancelled' || row.status === 'delivered') {
    throw new WarehouseError('EXIT_CHECK_SHIPMENT_CLOSED', 'برای مرسوله بسته‌شده کنترل خروج ثبت نمی‌شود.', 409);
  }
  const lines = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM crm.shipments_items WHERE parent_id = $1`, [input.shipmentId]
  );
  const itemsChecked = Number(lines.rows[0].count);
  if (itemsChecked === 0 || passedLines + failedLines !== itemsChecked) {
    throw new WarehouseError('EXIT_CHECK_COUNT_MISMATCH', `جمع اقلام تأییدشده و ردشده باید برابر ${itemsChecked} قلم مرسوله باشد.`, 409);
  }
  const passed = failedLines === 0;
  try {
    const r = await client.query(
      `INSERT INTO crm.warehouse_exit_checks(id, source_binding, check_code, order_id, shipment_id, checked_by_user_id,
          checked_by_name, checked_at, status, items_checked, items_passed, items_failed, failure_reason, note)
       VALUES($1,$2,$3,$4,$5,$6,$7,now(),$8,$9,$10,$11,$12,$13)
       RETURNING id, check_code, order_id, shipment_id, checked_by_name, checked_at, status, items_checked, items_passed, items_failed, failure_reason, note`,
      [input.id, CRM_NATIVE_INVENTORY_BINDING, code, input.orderId, input.shipmentId, input.checkerUserId,
        input.checkerName, passed ? 'passed' : 'failed', itemsChecked, passedLines, failedLines,
        passed ? null : (input.failureReason ?? null), input.note ?? null]
    );
    return numbers(r.rows[0], EXIT_NUMBERS);
  } catch (error) {
    if (uniqueViolation(error)) throw new WarehouseError('EXIT_CHECK_DUPLICATE', 'کد بررسی قبلاً ثبت شده است.', 409);
    throw error;
  }
}
