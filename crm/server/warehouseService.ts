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

import { createHash } from 'crypto';
import type { SqlClient } from '../../server/db/connection.ts';
import { CRM_NATIVE_INVENTORY_BINDING, validateSku, createReservation, releaseReservation } from './inventoryReservationService.ts';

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
    const received = decimalText(item.receivedQty, true);
    if(Number(received)<0)throw new WarehouseError('INVALID_QUANTITY','مقدار دریافتی نمی‌تواند منفی باشد.',422);
    const expected=decimalText(item.expectedQty,false);
    if(Number(expected)<=0)throw new WarehouseError('INVALID_QUANTITY','مقدار مورد انتظار باید مثبت باشد.',422);
    return {
      ...item,
      sku: validateSku(String(item.sku ?? '')),
      receivedQty: received,
      expectedQty: expected,
    };
  });
  const source=await client.query<{source_binding:string;generation:string}>(`SELECT c.source_binding,c.generation::text AS generation FROM crm.sepidyar_v1_sync_config c JOIN crm.sepidyar_v1_sync_resource_state s ON s.source_binding=c.source_binding AND s.resource='products' AND s.generation=c.generation AND s.state='ok' WHERE c.id=1 AND c.enabled=true AND c.state='ok' AND 'products'=ANY(c.resources) FOR SHARE OF c,s`);
  if(!source.rows[0])throw new WarehouseError('SEPIDAR_PRODUCT_CATALOG_UNAVAILABLE','فهرست معتبر و همگام‌شده کالا در سپیدار در دسترس نیست؛ رسید قابل ثبت نیست.',503);
  const binding=source.rows[0].source_binding,generation=String(source.rows[0].generation);
  for(const item of items){
    const matches=await client.query<{external_id:string;title:string;unit_title:string;sellable:boolean;is_active:boolean}>(`SELECT external_id::text,title,unit_title,sellable,is_active FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2 AND code=$3 ORDER BY external_id`,[binding,generation,item.sku]);
    if(matches.rows.length!==1)throw new WarehouseError(matches.rows.length?'SEPIDAR_ITEM_CODE_AMBIGUOUS':'SEPIDAR_ITEM_NOT_FOUND',matches.rows.length?'کد کالا در سپیدار یکتا نیست؛ ثبت رسید متوقف شد.':'کد کالا در فهرست فعلی سپیدار پیدا نشد.',409);
    const official=matches.rows[0];
    if(!official.is_active||!official.sellable)throw new WarehouseError('SEPIDAR_ITEM_NOT_SELLABLE','کالای انتخاب‌شده در سپیدار غیرفعال یا غیرقابل فروش است.',409);
    if(String(item.title||'').trim()!==official.title)throw new WarehouseError('SEPIDAR_ITEM_TITLE_MISMATCH','نام کالا با عنوان رسمی سپیدار یکسان نیست.',409);
    if(String(item.unit||'').trim()!==official.unit_title)throw new WarehouseError('SEPIDAR_ITEM_UNIT_MISMATCH','واحد کالا با واحد رسمی سپیدار یکسان نیست.',409);
    const qtyCheck=await client.query<{allowed:boolean}>('SELECT $1::numeric <= $2::numeric AS allowed',[item.receivedQty,item.expectedQty]);
    if(qtyCheck.rows[0]?.allowed!==true)throw new WarehouseError('RECEIPT_QTY_EXCEEDS_EXPECTED','مقدار دریافتی نمی‌تواند از مقدار مورد انتظار بیشتر باشد؛ مازاد باید جداگانه بررسی شود.',409);
  }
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
  const quarantined:string[]=[];
  for(const item of items){if(String(item.conditionNote||'').trim()&&Number(item.receivedQty)>0){const hold=await createReservation(client,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:`QTN-${input.id.replace(/[^A-Za-z0-9._-]/g,'').slice(-36)}-${item.itemId.replace(/[^A-Za-z0-9._-]/g,'').slice(-12)}`,sku:item.sku,quantity:item.receivedQty,locationId:item.locationId??null,note:`quarantine:receipt:${input.id}:${item.itemId}:${String(item.conditionNote).trim()}`,reservedByUserId:input.actorUserId,reservedByName:input.actorName});quarantined.push(String(hold.id));}}
  return { receipt: header.rows[0], items: lines.rows.map((row) => numbers(row, RECEIPT_ITEM_NUMBERS)), quarantinedReservationIds:quarantined };
}

// ---------- Discrepancies ----------

export async function listDiscrepancies(client: SqlClient) {
  const r = await client.query(
    `SELECT id, discrepancy_code, sku, location_id, system_qty, physical_qty, difference_qty, reason_category,
            reason_details, reported_by_name, reported_at, status, resolved_at, resolution_note, adjustment_ledger_id
       FROM crm.inventory_discrepancies WHERE source_binding = $1 ORDER BY reported_at DESC LIMIT 200`,
    [CRM_NATIVE_INVENTORY_BINDING]
  );
  return r.rows.map((row) => numbers(row, DISCREPANCY_NUMBERS));
}

export async function resolveDiscrepancy(client:SqlClient,input:{
 id:string;action:'investigate'|'approve'|'reject';reason:string;actorUserId:string;actorName:string;
}){
 const reason=requireText(input.reason,'DISCREPANCY_RESOLUTION_REQUIRED','شرح رسیدگی یا علت تصمیم الزامی است.');
 if(reason.length>500)throw new WarehouseError('DISCREPANCY_RESOLUTION_TOO_LONG','شرح رسیدگی حداکثر ۵۰۰ نویسه است.',422);
 const found=await client.query(`SELECT id,sku,location_id,system_qty::text,physical_qty::text,difference_qty::text,status
   FROM crm.inventory_discrepancies WHERE id=$1 AND source_binding=$2 FOR UPDATE`,[input.id,CRM_NATIVE_INVENTORY_BINDING]);
 const row=found.rows[0];
 if(!row)throw new WarehouseError('DISCREPANCY_NOT_FOUND','مغایرت موجودی یافت نشد.',404);
 if(!['open','investigating'].includes(row.status))throw new WarehouseError('DISCREPANCY_ALREADY_DECIDED','مغایرت قبلاً تعیین تکلیف شده است.',409);
 await assertCurrentSepidarSku(client,String(row.sku));
 if(input.action==='investigate'){
  const updated=await client.query(`UPDATE crm.inventory_discrepancies SET status='investigating',resolution_note=$3,
    resolved_by_user_id=$4 WHERE id=$1 AND source_binding=$2
    RETURNING id,discrepancy_code,sku,location_id,system_qty,physical_qty,difference_qty,reason_category,reason_details,reported_by_name,reported_at,status,resolution_note`,
    [input.id,CRM_NATIVE_INVENTORY_BINDING,reason,input.actorUserId]);
  return numbers(updated.rows[0],DISCREPANCY_NUMBERS);
 }
 if(input.action==='reject'){
  const updated=await client.query(`UPDATE crm.inventory_discrepancies SET status='rejected',resolution_note=$3,
    resolved_by_user_id=$4,resolved_at=now() WHERE id=$1 AND source_binding=$2 AND status IN ('open','investigating')
    RETURNING id,discrepancy_code,sku,location_id,system_qty,physical_qty,difference_qty,reason_category,reason_details,reported_by_name,reported_at,status,resolution_note`,
    [input.id,CRM_NATIVE_INVENTORY_BINDING,reason,input.actorUserId]);
  if(updated.rowCount!==1)throw new WarehouseError('DISCREPANCY_ALREADY_DECIDED','مغایرت همزمان تعیین تکلیف شده است.',409);
  return numbers(updated.rows[0],DISCREPANCY_NUMBERS);
 }
 await lockSku(client,row.sku);
 const current=await physicalAndReserved(client,row.sku);
 if(Number(current.physical)!==Number(row.system_qty))throw new WarehouseError('DISCREPANCY_STALE','موجودی پس از ثبت مغایرت تغییر کرده است؛ شمارش مجدد لازم است.',409);
 const delta=Number(row.difference_qty);
 if(!Number.isFinite(delta)||delta===0)throw new WarehouseError('DISCREPANCY_NO_ADJUSTMENT','مقدار اصلاح موجودی معتبر نیست.',409);
 const reservedCheck=await client.query('SELECT ($1::numeric + $2::numeric) >= $3::numeric AS allowed',[current.physical,String(delta),current.reserved]);
 if(reservedCheck.rows[0]?.allowed!==true)throw new WarehouseError('DISCREPANCY_RESERVED_STOCK_PROTECTED','اصلاح کاهشی، موجودی رزروشده سفارش‌ها را نقض می‌کند.',409);
 const ledger=await insertLedger(client,{sku:row.sku,locationId:row.location_id||null,warehouseName:'اصلاح مغایرت انبار',eventType:'adjust',delta:String(delta),referenceType:'discrepancy',referenceId:input.id,actorUserId:input.actorUserId,actorName:input.actorName,reason,note:'تطبیق شمارش فیزیکی با مغایرت '+input.id});
 const updated=await client.query(`UPDATE crm.inventory_discrepancies SET status='resolved',resolution_note=$3,
   resolved_by_user_id=$4,resolved_at=now(),adjustment_ledger_id=$5
   WHERE id=$1 AND source_binding=$2 AND status IN ('open','investigating')
   RETURNING id,discrepancy_code,sku,location_id,system_qty,physical_qty,difference_qty,reason_category,reason_details,reported_by_name,reported_at,status,resolution_note,adjustment_ledger_id`,
   [input.id,CRM_NATIVE_INVENTORY_BINDING,reason,input.actorUserId,ledger.id]);
 if(updated.rowCount!==1)throw new WarehouseError('DISCREPANCY_ALREADY_DECIDED','مغایرت همزمان تعیین تکلیف شده است.',409);
 return numbers(updated.rows[0],DISCREPANCY_NUMBERS);
}

async function assertCurrentSepidarSku(client:SqlClient,sku:string){
 const source=await client.query(`SELECT c.source_binding,c.generation::text AS generation FROM crm.sepidyar_v1_sync_config c
  JOIN crm.sepidyar_v1_sync_resource_state s ON s.source_binding=c.source_binding AND s.resource='products'
   AND s.generation=c.generation AND s.state='ok'
  WHERE c.id=1 AND c.enabled=true AND c.state='ok' AND 'products'=ANY(c.resources)`);
 if(!source.rows[0])throw new WarehouseError('SEPIDAR_PRODUCT_CATALOG_UNAVAILABLE','فهرست معتبر کالا از سپیدار در دسترس نیست؛ عملیات انبار متوقف شد.',503);
 const matches=await client.query(`SELECT external_id FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2 AND code=$3 ORDER BY external_id`,
  [source.rows[0].source_binding,String(source.rows[0].generation),sku]);
 if(matches.rows.length!==1)throw new WarehouseError(matches.rows.length?'SEPIDAR_ITEM_CODE_AMBIGUOUS':'SEPIDAR_ITEM_NOT_FOUND','کد کالا باید در مرجع فعلی سپیدار یکتا باشد.',409);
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
  await assertCurrentSepidarSku(client,sku);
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

/** Create a pending exit review using the shipment's persisted lines as the count authority. */

export async function readShipmentExitLines(client:SqlClient,shipmentId:string,orderId:string){
 const result=await client.query(`
  SELECT si.order_item_id,si.sku,si.title,si.quantity::text AS quantity,
         COALESCE(oi.brand,'') AS brand,COALESCE(oi.size,'') AS size,
         COALESCE(oi.model,'') AS model,oi.unit,
         COALESCE(oi.accounting_code,'') AS accounting_code,
         COALESCE(oi.vitrin_code,'') AS vitrin_code
    FROM crm.shipments s
    JOIN crm.shipments_items si ON si.parent_id=s.id
    JOIN crm.orders_items oi ON oi.parent_id=s.order_id AND oi.id=si.order_item_id
   WHERE s.id=$1 AND s.order_id=$2 ORDER BY si.position
 `,[shipmentId,orderId]);
 const count=await client.query('SELECT COUNT(*)::text AS count FROM crm.shipments_items WHERE parent_id=$1',[shipmentId]);
 if(result.rows.length!==Number(count.rows[0]?.count??0))throw new WarehouseError('EXIT_LINE_ORDER_ITEM_UNLINKED','یک یا چند قلم مرسوله به قلم اصلی سفارش متصل نیست.',409);
 return result.rows;
}

export async function createPendingExitCheck(client: SqlClient, input: {
  id:string; checkCode:string; orderId:string; shipmentId:string; checkedLines:unknown; lineChecks?:unknown;
  passedLines:unknown; failedLines:unknown; failureReason?:string|null; note?:string|null;
  checkerUserId:string; checkerName:string;
}) {
  const code=requireCode(input.checkCode,'کد بررسی نامعتبر است.');
  const checked=Number(input.checkedLines),passed=Number(input.passedLines),failed=Number(input.failedLines);
  if(![checked,passed,failed].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=2147483647)||checked<=0||passed+failed!==checked)
    throw new WarehouseError('INVALID_COUNT','تعداد اقلام کنترل‌شده معتبر نیست.',422);
  if(failed>0&&!String(input.failureReason||'').trim())
    throw new WarehouseError('EXIT_FAILURE_REASON_REQUIRED','برای اقلام ردشده ثبت علت مغایرت الزامی است.',422);
  const shipment=await client.query<{order_id:string;status:string}>(
    'SELECT order_id,status FROM crm.shipments WHERE id=$1 FOR UPDATE',[input.shipmentId]
  );
  const row=shipment.rows[0];
  if(!row)throw new WarehouseError('SHIPMENT_NOT_FOUND','مرسوله پیدا نشد.',404);
  if(String(row.order_id)!==String(input.orderId))
    throw new WarehouseError('EXIT_CHECK_SHIPMENT_MISMATCH','مرسوله متعلق به این سفارش نیست.',409);
  if(row.status==='cancelled'||row.status==='delivered')
    throw new WarehouseError('EXIT_CHECK_SHIPMENT_CLOSED','مرسوله بسته‌شده قابل کنترل خروج نیست.',409);
  const lines=await client.query<{count:string}>(
    'SELECT COUNT(*)::text AS count FROM crm.shipments_items WHERE parent_id=$1',[input.shipmentId]
  );
  const actual=Number(lines.rows[0]?.count??0);
  if(actual<=0||checked!==actual)
    throw new WarehouseError('EXIT_CHECK_COUNT_MISMATCH',`تعداد کنترل باید دقیقاً برابر ${actual} قلم ثبت‌شده در مرسوله باشد.`,409);
  let persistedNote=input.note??null;
  if(input.lineChecks!==undefined){
    if(!Array.isArray(input.lineChecks)||input.lineChecks.length!==actual)
      throw new WarehouseError('EXIT_LINE_CHECKS_REQUIRED','برای هر قلم مرسوله باید کنترل هویتی و مقداری جداگانه ثبت شود.',422);
    const official=await client.query(`
      SELECT si.order_item_id,si.sku,si.title,si.quantity::text AS quantity,
             oi.brand,oi.size,oi.model,oi.unit,oi.accounting_code,oi.vitrin_code
        FROM crm.shipments s
        JOIN crm.shipments_items si ON si.parent_id=s.id
        JOIN crm.orders_items oi ON oi.parent_id=s.order_id AND oi.id=si.order_item_id
       WHERE s.id=$1 AND s.order_id=$2 ORDER BY si.position
    `,[input.shipmentId,input.orderId]);
    if(official.rows.length!==actual)throw new WarehouseError('EXIT_LINE_ORDER_ITEM_UNLINKED','یک یا چند قلم مرسوله به قلم اصلی سفارش متصل نیست؛ خروج مسدود است.',409);
    const normalized:any[]=[];
    for(const source of official.rows){
      const check=(input.lineChecks as any[]).find(x=>String(x?.order_item_id||'')===String(source.order_item_id));
      if(!check||String(check.sku||'')!==String(source.sku)||String(check.title||'')!==String(source.title)||
         String(check.brand||'')!==String(source.brand||'')||String(check.size||'')!==String(source.size||'')||
         String(check.model||'')!==String(source.model||'')||String(check.unit||'')!==String(source.unit||'')||
         String(check.accounting_code||'')!==String(source.accounting_code||'')||String(check.vitrin_code||'')!==String(source.vitrin_code||'')||
         String(check.quantity||'')!==String(source.quantity))
        throw new WarehouseError('EXIT_LINE_IDENTITY_MISMATCH','شناسه، کد، برند، مشخصات، عنوان، واحد یا مقدار قلم با سفارش اصلی منطبق نیست.',409);
      const counted=decimalText(check.counted_quantity,true);
      if(Number(counted)<0)throw new WarehouseError('EXIT_LINE_COUNT_INVALID','شمارش فیزیکی قلم معتبر نیست.',422);
      const equal=await client.query<{same:boolean}>('SELECT $1::numeric=$2::numeric AS same',[counted,String(source.quantity)]);
      const result=String(check.result||'');
      const failureReason=String(check.failure_reason||'').trim();
      if(!['passed','failed'].includes(result))throw new WarehouseError('EXIT_LINE_VERDICT_REQUIRED','نتیجه کنترل هر قلم باید مشخص شود.',422);
      if(result==='passed'&&equal.rows[0]?.same!==true)throw new WarehouseError('EXIT_LINE_QUANTITY_MISMATCH','قلمی با شمارش متفاوت نمی‌تواند تأیید شود.',409);
      if((result==='failed'||equal.rows[0]?.same!==true)&&!failureReason)throw new WarehouseError('EXIT_LINE_FAILURE_REASON_REQUIRED','برای قلم دارای مغایرت، علت رد الزامی است.',422);
      normalized.push({order_item_id:source.order_item_id,sku:source.sku,title:source.title,brand:source.brand,size:source.size,model:source.model,unit:source.unit,accounting_code:source.accounting_code,vitrin_code:source.vitrin_code,expected_quantity:source.quantity,counted_quantity:counted,result:result==='failed'||equal.rows[0]?.same!==true?'failed':'passed',failure_reason:failureReason||null});
    }
    const derivedPassed=normalized.filter(x=>x.result==='passed').length;
    const derivedFailed=normalized.length-derivedPassed;
    if(derivedPassed!==passed||derivedFailed!==failed)throw new WarehouseError('EXIT_LINE_COUNT_SUMMARY_MISMATCH','جمع اقلام تأیید و رد با ریزکنترل‌ها یکسان نیست.',409);
    persistedNote=JSON.stringify({operatorNote:input.note??null,lineChecks:normalized});
  }
  try{
    const result=await client.query(
      `INSERT INTO crm.warehouse_exit_checks
        (id,source_binding,check_code,order_id,shipment_id,checked_by_user_id,checked_by_name,
         checked_at,status,items_checked,items_passed,items_failed,failure_reason,note)
       VALUES($1,$2,$3,$4,$5,$6,$7,now(),'pending',$8,$9,$10,$11,$12)
       RETURNING id,check_code,order_id,shipment_id,checked_by_user_id,checked_by_name,
                 checked_at,status,items_checked,items_passed,items_failed,failure_reason,note`,
      [input.id,CRM_NATIVE_INVENTORY_BINDING,code,input.orderId,input.shipmentId,input.checkerUserId,input.checkerName,
       actual,passed,failed,failed>0?String(input.failureReason).trim():null,persistedNote]
    );
    return numbers(result.rows[0],EXIT_NUMBERS);
  }catch(error){
    if(uniqueViolation(error))throw new WarehouseError('EXIT_CHECK_DUPLICATE','کد بررسی قبلاً ثبت شده است.',409);
    throw error;
  }
}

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

/**
 * Commit a physical warehouse dispatch. A passed exit check only authorizes this
 * transaction; it does not move stock. This function is the sole point that posts
 * the immutable shipment ledger debit and consumes the order's active reservation.
 */
export async function dispatchShipment(client:SqlClient,input:{
 shipmentId:string;actorUserId:string;actorName:string;
}){
 const shipment=await client.query<{id:string;order_id:string;contact_id:string|null;status:string;customer_name:string}>(
  `SELECT id,order_id,contact_id,status,customer_name FROM crm.shipments WHERE id=$1 FOR UPDATE`,[input.shipmentId]);
 const sh=shipment.rows[0];
 if(!sh)throw new WarehouseError('SHIPMENT_NOT_FOUND','مرسوله پیدا نشد.',404);
 if(!sh.contact_id)throw new WarehouseError('SHIPMENT_CUSTOMER_REQUIRED','مرسوله شناسه مشتری معتبر ندارد؛ خروج متوقف شد.',409);
 if(sh.status==='cancelled'||sh.status==='delivered')throw new WarehouseError('SHIPMENT_CLOSED','مرسوله بسته شده و قابل خروج نیست.',409);
 const exit=await latestExitCheckPassed(client,sh.id);
 if(!exit)throw new WarehouseError('SHIPMENT_EXIT_NOT_AUTHORIZED','کنترل خروج نهایی این مرسوله تأیید نشده است.',409);
 const lines=await client.query<{order_item_id:string;sku:string;title:string;quantity:string;unit:string}>(
  `SELECT si.order_item_id,si.sku,si.title,si.quantity::text,COALESCE(oi.unit,'') AS unit
     FROM crm.shipments_items si
     LEFT JOIN crm.orders_items oi ON oi.parent_id=$2 AND oi.id=si.order_item_id AND oi.sku=si.sku
    WHERE si.parent_id=$1 ORDER BY si.position FOR UPDATE OF si`,[sh.id,sh.order_id]);
 if(!lines.rows.length)throw new WarehouseError('SHIPMENT_LINES_REQUIRED','مرسوله قلم قابل خروج ندارد.',409);
 const bySku=new Map<string,{quantity:string;unit:string;lines:{order_item_id:string;quantity:string}[]}>();
 for(const line of lines.rows){
  const q=await client.query<{valid:boolean}>(`SELECT $1::numeric>0 AS valid`,[line.quantity]);
  if(q.rows[0]?.valid!==true)throw new WarehouseError('SHIPMENT_QUANTITY_INVALID','مقدار خروج باید مثبت باشد.',409);
  const old=bySku.get(line.sku)||{quantity:'0',unit:line.unit,lines:[]};
  if(!line.unit||old.unit!==line.unit)throw new WarehouseError('SHIPMENT_UNIT_UNVERIFIED','واحد واقعی قلم سفارش موجود یا یکتا نیست؛ خروج با واحد حدسی ممنوع است.',409);
  const sum=await client.query<{value:string}>(`SELECT $1::numeric+$2::numeric AS value`,[old.quantity,line.quantity]);
  old.quantity=sum.rows[0].value;old.lines.push({order_item_id:line.order_item_id,quantity:line.quantity});bySku.set(line.sku,old);
 }
 // Replay is detected from immutable ledger metadata, not from mutable reservation balances.
 let allPrior=true;
 for(const [sku,group] of bySku){
  const prefix=sh.id+':'+sku;
  const prior=await client.query<{quantity_delta:string;note:string|null}>(`SELECT quantity_delta::text,note FROM crm.inventory_stock_ledger
    WHERE source_binding=$1 AND event_type='ship' AND reference_type='shipment'
      AND (reference_id=$2 OR reference_id LIKE $3)`,[CRM_NATIVE_INVENTORY_BINDING,prefix,prefix+':loc:%']);
  if(!prior.rows.length){allPrior=false;continue;}
  const total=await client.query<{value:string}>(`SELECT COALESCE(SUM(-quantity_delta),0)::text AS value FROM crm.inventory_stock_ledger
    WHERE source_binding=$1 AND event_type='ship' AND reference_type='shipment'
      AND (reference_id=$2 OR reference_id LIKE $3)`,[CRM_NATIVE_INVENTORY_BINDING,prefix,prefix+':loc:%']);
  const exact=await client.query<{same:boolean}>(`SELECT $1::numeric=$2::numeric AS same`,[total.rows[0].value,group.quantity]);
  if(exact.rows[0]?.same!==true)throw new WarehouseError('SHIPMENT_LEDGER_PARTIAL','دفتر خروج این مرسوله ناقص یا متعارض است؛ ارسال مجدد متوقف و تطبیق لازم است.',409);
  for(const row of prior.rows){
   let meta:any={};try{meta=JSON.parse(String(row.note||''));}catch{}
   if(meta.shipmentId!==sh.id||meta.orderId!==sh.order_id||meta.contactId!==sh.contact_id||meta.unit!==group.unit)
    throw new WarehouseError('SHIPMENT_LEDGER_CONFLICT','مدرک خروج با هویت سفارش، مشتری یا واحد فعلی تطبیق ندارد.',409);
  }
 }
 if(allPrior){
  return {shipmentId:sh.id,status:sh.status,physicalDispatchCommitted:true,deduplicated:true,
   items:[...bySku].map(([sku,x])=>({sku,quantity:Number(x.quantity),unit:x.unit}))};
 }
 // A partially present ledger is corruption; never create a second debit beside it.
 for(const [sku] of bySku){
  const prefix=sh.id+':'+sku;
  const prior=await client.query(`SELECT 1 FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='ship' AND reference_type='shipment' AND (reference_id=$2 OR reference_id LIKE $3) LIMIT 1`,
   [CRM_NATIVE_INVENTORY_BINDING,prefix,prefix+':loc:%']);
  if(prior.rowCount)throw new WarehouseError('SHIPMENT_LEDGER_PARTIAL','بخشی از خروج قبلاً ثبت شده است؛ ارسال مجدد متوقف و تطبیق لازم است.',409);
 }
 for(const [sku,group] of bySku){
  await lockSku(client,sku);
  const reservations=await client.query<{id:string;quantity_reserved:string;location_id:string|null;warehouse_name:string|null}>(
   `SELECT r.id,r.quantity_reserved::text,r.location_id,l.warehouse_name
      FROM crm.inventory_reservations r
      LEFT JOIN crm.inventory_locations l ON l.source_binding=r.source_binding AND l.id=r.location_id AND l.is_active=true
     WHERE r.source_binding=$1 AND r.order_id=$2 AND r.contact_id=$3 AND r.sku=$4 AND r.status='active'
       AND (r.expires_at IS NULL OR r.expires_at>now())
     ORDER BY r.reserved_at,r.id FOR UPDATE OF r`,
   [CRM_NATIVE_INVENTORY_BINDING,sh.order_id,sh.contact_id,sku]);
  let remaining=group.quantity;
  const allocations=new Map<string,{locationId:string|null;warehouseName:string;quantity:string;reservationIds:string[]}>();
  for(const reservation of reservations.rows){
   if(reservation.location_id&&!reservation.warehouse_name)
    throw new WarehouseError('RESERVATION_LOCATION_NOT_FOUND','مکان رزرو حذف یا غیرفعال شده است؛ خروج بدون مرجع انبار متوقف شد.',409);
   const part=await client.query<{take:string;remaining:string}>(
    `SELECT LEAST($1::numeric,$2::numeric)::text AS take,
            GREATEST($1::numeric-$2::numeric,0)::text AS remaining`,[remaining,reservation.quantity_reserved]);
   const take=part.rows[0].take;
   if(take==='0')continue;
   const complete=await client.query<{done:boolean}>(`SELECT $1::numeric=$2::numeric AS done`,[take,reservation.quantity_reserved]);
   await client.query(
    `UPDATE crm.inventory_reservations SET
       quantity_reserved=CASE WHEN $3::boolean THEN quantity_reserved ELSE quantity_reserved-$4::numeric END,
       status=CASE WHEN $3::boolean THEN 'fulfilled' ELSE 'active' END,
       fulfilled_at=CASE WHEN $3::boolean THEN now() ELSE fulfilled_at END
     WHERE id=$1 AND source_binding=$2 AND status='active'`,
    [reservation.id,CRM_NATIVE_INVENTORY_BINDING,complete.rows[0].done,take]);
   const bucket=reservation.location_id||'__unassigned__';
   const old=allocations.get(bucket)||{locationId:reservation.location_id,warehouseName:reservation.warehouse_name||'انبار نامشخص؛ رزرو فاقد مکان',quantity:'0',reservationIds:[]};
   const sum=await client.query<{value:string}>(`SELECT $1::numeric+$2::numeric AS value`,[old.quantity,take]);
   old.quantity=sum.rows[0].value;old.reservationIds.push(reservation.id);allocations.set(bucket,old);
   remaining=part.rows[0].remaining;
   if(remaining==='0')break;
  }
  const enough=await client.query<{ok:boolean}>(`SELECT $1::numeric=0 AS ok`,[remaining]);
  if(enough.rows[0]?.ok!==true)throw new WarehouseError('SHIPMENT_RESERVATION_INSUFFICIENT','رزرو فعال و متعلق به همین سفارش/مشتری برای تمام مقدار خروج کافی نیست.',409);
  for(const allocation of allocations.values()){
   const ref=allocation.locationId?sh.id+':'+sku+':loc:'+allocation.locationId:sh.id+':'+sku;
   await insertLedger(client,{sku,locationId:allocation.locationId,warehouseName:allocation.warehouseName,eventType:'ship',delta:'-'+allocation.quantity,
    referenceType:'shipment',referenceId:ref,actorUserId:input.actorUserId,actorName:input.actorName,
    reason:'خروج فیزیکی مرسوله '+sh.id,
    note:JSON.stringify({shipmentId:sh.id,orderId:sh.order_id,contactId:sh.contact_id,sku,quantity:allocation.quantity,unit:group.unit,
      locationId:allocation.locationId,warehouseName:allocation.warehouseName,reservationIds:allocation.reservationIds})});
  }
  for(const line of group.lines){
   const updated=await client.query(
    `UPDATE crm.orders_items SET shipped_quantity=shipped_quantity+$4::numeric
      WHERE parent_id=$1 AND id=$2 AND sku=$3 AND shipped_quantity+$4::numeric<=quantity
      RETURNING id`,[sh.order_id,line.order_item_id,sku,line.quantity]);
   if(updated.rowCount!==1)throw new WarehouseError('SHIPMENT_ORDER_QUANTITY_EXCEEDED','مقدار خروج از مانده قابل ارسال قلم سفارش بیشتر است.',409);
  }
 }
 const updated=await client.query(
  `UPDATE crm.shipments SET status='in_transit',updated_at=now()::text WHERE id=$1 AND status IN ('ready','in_transit') RETURNING id,status`,[sh.id]);
 if(updated.rowCount!==1)throw new WarehouseError('SHIPMENT_STATUS_CONFLICT','وضعیت مرسوله برای خروج فیزیکی معتبر نیست.',409);
 return {shipmentId:sh.id,status:updated.rows[0].status,physicalDispatchCommitted:true,deduplicated:false,
  items:[...bySku].map(([sku,x])=>({sku,quantity:Number(x.quantity),unit:x.unit}))};
}


/** Proof-backed delivery is a zero-delta ledger event, separate from physical dispatch. */
export async function recordShipmentDelivery(client:SqlClient,input:{
 shipmentId:string;deliveryId:string;proofReference:string;deliveredAt:string;
 items:{sku:string;quantity:unknown}[];actorUserId:string;actorName:string;
}){
 const shipmentId=requireText(input.shipmentId,'SHIPMENT_ID_REQUIRED','شناسه مرسوله الزامی است.');
 const deliveryId=requireText(input.deliveryId,'DELIVERY_ID_REQUIRED','شناسه یکتای تحویل الزامی است.');
 const proofReference=requireText(input.proofReference,'DELIVERY_PROOF_REQUIRED','مرجع مدرک تحویل الزامی است.');
 const deliveredAt=new Date(input.deliveredAt);
 if(deliveryId.length>120||proofReference.length>240||!input.deliveredAt||!Number.isFinite(deliveredAt.getTime()))
  throw new WarehouseError('DELIVERY_EVIDENCE_INVALID','شناسه، مرجع مدرک یا تاریخ تحویل معتبر نیست.',422);
 if(!input.items.length)throw new WarehouseError('DELIVERY_ITEMS_REQUIRED','مقدار تحویل‌شده هر قلم الزامی است.',422);
 const locked=await client.query<{id:string;order_id:string;contact_id:string|null;status:string}>(
  `SELECT id,order_id,contact_id,status FROM crm.shipments WHERE id=$1 FOR UPDATE`,[shipmentId]);
 const sh=locked.rows[0];
 if(!sh)throw new WarehouseError('SHIPMENT_NOT_FOUND','مرسوله پیدا نشد.',404);
 if(!sh.contact_id)throw new WarehouseError('SHIPMENT_CUSTOMER_REQUIRED','شناسه مشتری مرسوله معتبر نیست.',409);
 if(!['in_transit','delivered'].includes(sh.status))throw new WarehouseError('SHIPMENT_NOT_DISPATCHED','تحویل فقط پس از خروج فیزیکی مجاز است.',409);
 const dispatched=await client.query<{sku:string;quantity:string}>(`SELECT sku,SUM(quantity)::text AS quantity FROM crm.shipments_items WHERE parent_id=$1 GROUP BY sku ORDER BY sku`,[shipmentId]);
 if(!dispatched.rows.length)throw new WarehouseError('SHIPMENT_LINES_REQUIRED','مرسوله قلمی برای تحویل ندارد.',409);
 const dispatchRefs=dispatched.rows.map(x=>shipmentId+':'+x.sku);
 const dispatchPatterns=dispatched.rows.map(x=>shipmentId+':'+x.sku+':loc:%');
 const dispatchRows=await client.query<{reference_id:string;quantity_delta:string;created_at:string;location_id:string|null;warehouse_name:string;note:string|null}>(`SELECT reference_id,quantity_delta::text,created_at,location_id,warehouse_name,note
   FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='ship' AND reference_type='shipment'
    AND (reference_id=ANY($2::text[]) OR reference_id LIKE ANY($3::text[])) ORDER BY created_at,id`,
  [CRM_NATIVE_INVENTORY_BINDING,dispatchRefs,dispatchPatterns]);
 const dispatchOrigins=new Map<string,any[]>();
 for(const line of dispatched.rows){
  const rows=dispatchRows.rows.filter(row=>row.reference_id===shipmentId+':'+line.sku||row.reference_id.startsWith(shipmentId+':'+line.sku+':loc:'));
  if(!rows.length)throw new WarehouseError('SHIPMENT_NOT_PHYSICALLY_DISPATCHED','دفتر خروج فیزیکی کامل برای همه اقلام مرسوله وجود ندارد؛ تحویل مسدود شد.',409);
  const total=await client.query<{quantity:string;unit:string|null}>(
   `SELECT COALESCE(SUM(-quantity_delta),0)::text AS quantity,MIN(note::jsonb->>'unit') AS unit
      FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='ship' AND reference_type='shipment'
       AND (reference_id=$2 OR reference_id LIKE $3)`,
   [CRM_NATIVE_INVENTORY_BINDING,shipmentId+':'+line.sku,shipmentId+':'+line.sku+':loc:%']);
  const exact=await client.query<{ok:boolean}>(`SELECT $1::numeric=$2::numeric AS ok`,[total.rows[0]?.quantity,line.quantity]);
  if(!exact.rows[0]?.ok||!total.rows[0]?.unit)throw new WarehouseError('SHIPMENT_DISPATCH_EVIDENCE_INVALID','مقدار یا واحد دفتر خروج با قلم مرسوله تطبیق ندارد.',409);
  const origins=rows.map(row=>{
   let meta:any={};try{meta=JSON.parse(String(row.note||''));}catch{}
   if(meta.shipmentId!==shipmentId||meta.orderId!==sh.order_id||meta.contactId!==sh.contact_id||meta.sku!==line.sku||meta.unit!==total.rows[0].unit)
    throw new WarehouseError('SHIPMENT_DISPATCH_EVIDENCE_INVALID','مدرک مبدأ خروج با سفارش، مشتری یا واحد واقعی تطبیق ندارد.',409);
   return {locationId:row.location_id,warehouseName:row.warehouse_name,quantity:meta.quantity,unit:meta.unit,reservationIds:Array.isArray(meta.reservationIds)?meta.reservationIds:[]};
  });
  dispatchOrigins.set(line.sku,origins);
 }
 const dispatchAt=Math.max(...dispatchRows.rows.map(x=>new Date(x.created_at).getTime()));
 if(!Number.isFinite(dispatchAt)||deliveredAt.getTime()<dispatchAt||deliveredAt.getTime()>Date.now()+5*60*1000)
  throw new WarehouseError('DELIVERY_DATE_INVALID','زمان تحویل نمی‌تواند پیش از خروج فیزیکی یا در آینده باشد.',422);
 const expected=new Map(dispatched.rows.map(x=>[x.sku,x.quantity]));
 const seen=new Set<string>(),items:{sku:string;quantity:string}[]=[];
 for(const raw of input.items){
  const sku=validateSku(String(raw.sku||'')),quantity=decimalText(raw.quantity,false);
  if(Number(quantity)<=0||seen.has(sku)||!expected.has(sku))throw new WarehouseError('DELIVERY_ITEM_INVALID','قلم تحویل باید یکتا، مثبت و متعلق به همین مرسوله باشد.',422);
  seen.add(sku);items.push({sku,quantity});
 }
 for(const sku of [...seen].sort())await lockSku(client,sku);
 const refs=items.map(x=>shipmentId+':'+deliveryId+':'+x.sku);
 const prior=await client.query<{reference_id:string;note:string|null}>(`SELECT reference_id,note FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND reference_id=ANY($2::text[]) FOR UPDATE`,[CRM_NATIVE_INVENTORY_BINDING,refs]);
 if(prior.rows.length){
  if(prior.rows.length!==refs.length)throw new WarehouseError('DELIVERY_EVIDENCE_PARTIAL','مدرک تحویل با این شناسه ناقص است.',409);
  for(const item of items){
   const row=prior.rows.find(x=>x.reference_id===shipmentId+':'+deliveryId+':'+item.sku);let meta:any={};
   try{meta=JSON.parse(String(row?.note||''));}catch{}
   const exact=await client.query<{ok:boolean}>(`SELECT $1::numeric=$2::numeric AS ok`,[meta.deliveredQuantity,item.quantity]);
   if(meta.orderId!==sh.order_id||meta.contactId!==sh.contact_id||meta.proofReference!==proofReference||meta.deliveredAt!==deliveredAt.toISOString()||exact.rows[0]?.ok!==true)
    throw new WarehouseError('DELIVERY_IDEMPOTENCY_CONFLICT','شناسه تحویل قبلاً با اطلاعات دیگری ثبت شده است.',409);
  }
  return {shipmentId,deliveryId,status:sh.status,deduplicated:true,items:items.map(x=>({sku:x.sku,quantity:Number(x.quantity)}))};
 }
 for(const item of items){
  const sum=await client.query<{quantity:string}>(`SELECT COALESCE(SUM((note::jsonb->>'deliveredQuantity')::numeric),0)::text AS quantity FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND note::jsonb->>'shipmentId'=$2 AND note::jsonb->>'sku'=$3`,[CRM_NATIVE_INVENTORY_BINDING,shipmentId,item.sku]);
  const valid=await client.query<{ok:boolean}>(`SELECT $1::numeric+$2::numeric<=$3::numeric AS ok`,[sum.rows[0].quantity,item.quantity,expected.get(item.sku)]);
  if(valid.rows[0]?.ok!==true)throw new WarehouseError('DELIVERY_QUANTITY_EXCEEDS_DISPATCH','تحویل تجمعی از خروج فیزیکی همین مرسوله بیشتر است.',409);
  await insertLedger(client,{sku:item.sku,locationId:null,warehouseName:'شاهد تحویل مشتری',eventType:'count',delta:'0',referenceType:'shipment_delivery',
   referenceId:shipmentId+':'+deliveryId+':'+item.sku,actorUserId:input.actorUserId,actorName:input.actorName,reason:'تحویل قطعی مرسوله '+shipmentId,
   note:JSON.stringify({shipmentId,deliveryId,orderId:sh.order_id,contactId:sh.contact_id,sku:item.sku,deliveredQuantity:item.quantity,
    unit:dispatchOrigins.get(item.sku)?.[0]?.unit||null,originAllocations:dispatchOrigins.get(item.sku)||[],proofReference,deliveredAt:deliveredAt.toISOString()})});
 }
 const totals=await client.query<{sku:string;quantity:string}>(`SELECT note::jsonb->>'sku' AS sku,SUM((note::jsonb->>'deliveredQuantity')::numeric)::text AS quantity FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND note::jsonb->>'shipmentId'=$2 GROUP BY note::jsonb->>'sku'`,[CRM_NATIVE_INVENTORY_BINDING,shipmentId]);
 const complete=dispatched.rows.every(line=>Number(totals.rows.find(x=>x.sku===line.sku)?.quantity||0)>=Number(line.quantity));
 if(complete){
  const updated=await client.query(`UPDATE crm.shipments SET status='delivered',updated_at=now()::text WHERE id=$1 AND status IN ('in_transit','delivered') RETURNING status`,[shipmentId]);
  if(updated.rowCount!==1)throw new WarehouseError('SHIPMENT_DELIVERY_STATUS_CONFLICT','وضعیت مرسوله همزمان تغییر کرده است.',409);
 }
 const outboxEventId='evt-'+createHash('sha256').update('shipment-delivery:'+shipmentId+':'+deliveryId).digest('hex').slice(0,32);
 await client.query(`INSERT INTO crm."event_outbox"(id,event_type,aggregate_type,aggregate_id,payload,version,created_at,processed_at,retry_count) VALUES($1,'shipment_delivery_recorded','shipping',$2,$3::jsonb,1,now(),NULL,0)`,[outboxEventId,shipmentId,JSON.stringify({shipmentId,orderId:sh.order_id,deliveryId,status:complete?'delivered':'in_transit',createdBy:input.actorUserId})]);
 const orderLines=await client.query<{sku:string;quantity:string}>(`SELECT sku,SUM(quantity)::text AS quantity FROM crm.orders_items WHERE parent_id=$1 GROUP BY sku`,[sh.order_id]);
 const orderTotals=await client.query<{sku:string;quantity:string}>(`SELECT note::jsonb->>'sku' AS sku,SUM((note::jsonb->>'deliveredQuantity')::numeric)::text AS quantity FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND note::jsonb->>'orderId'=$2 AND note::jsonb->>'contactId'=$3 GROUP BY note::jsonb->>'sku'`,[CRM_NATIVE_INVENTORY_BINDING,sh.order_id,sh.contact_id]);
 const orderFullyDelivered=orderLines.rows.length>0&&orderLines.rows.every(line=>Number(orderTotals.rows.find(x=>x.sku===line.sku)?.quantity||0)>=Number(line.quantity));
 if(orderFullyDelivered)await client.query(`UPDATE crm.orders SET shipping_status='delivered',updated_at=now()::text WHERE id=$1`,[sh.order_id]);
 return {shipmentId,deliveryId,status:complete?'delivered':'in_transit',deduplicated:false,deliveredAt:deliveredAt.toISOString(),proofReference,
  items:items.map(x=>({sku:x.sku,quantity:Number(x.quantity)})),shipmentFullyDelivered:complete,orderFullyDelivered,outboxEventId};
}

/** Persist a zero-delta claim to serialize concurrent customer return requests. */
export async function claimCustomerReturn(client:SqlClient,input:{
 returnId:string;orderId:string;contactId:string;items:{sku:string;quantity:unknown}[];actorUserId:string;actorName:string;fullReturn?:boolean;
}){
 const returnId=requireText(input.returnId,'RETURN_ID_REQUIRED','شناسه مرجوعی الزامی است.');
 const orderId=requireText(input.orderId,'RETURN_ORDER_REQUIRED','سفارش مرجع الزامی است.');
 const contactId=requireText(input.contactId,'RETURN_CONTACT_REQUIRED','مشتری مرجع الزامی است.');
 const owner=await client.query(`SELECT id FROM crm.orders WHERE id=$1 AND contact_id=$2 FOR UPDATE`,[orderId,contactId]);
 if(owner.rows.length!==1)throw new WarehouseError('RETURN_ORDER_LINK_INVALID','سفارش و مشتری مرجوعی تطبیق ندارند.',409);
 if(!input.items.length)throw new WarehouseError('RETURN_ITEMS_REQUIRED','مرجوعی باید قلم داشته باشد.',422);
 const seen=new Set<string>();
 const orderLines=await client.query<{sku:string;quantity:string}>(`SELECT sku,SUM(quantity)::text AS quantity FROM crm.orders_items WHERE parent_id=$1 GROUP BY sku ORDER BY sku`,[orderId]);
 if(input.fullReturn&&(orderLines.rows.length!==input.items.length||orderLines.rows.some(row=>!input.items.some(item=>String(item.sku)===row.sku))))
  throw new WarehouseError('RETURN_FULL_QUANTITY_REQUIRED','مرجوعی کامل باید تمام اقلام یکتای سفارش را پوشش دهد.',409);
 for(const raw of [...input.items].sort((a,b)=>String(a.sku).localeCompare(String(b.sku)))){
  const sku=validateSku(String(raw.sku||'')),quantity=decimalText(raw.quantity,false);
  if(Number(quantity)<=0||seen.has(sku))throw new WarehouseError('RETURN_ITEM_INVALID','قلم مرجوعی باید یکتا و مثبت باشد.',422);
  seen.add(sku);await lockSku(client,sku);
  const line=await client.query<{count:number;quantity:string}>(`SELECT COUNT(*)::int AS count,SUM(quantity)::text AS quantity FROM crm.orders_items WHERE parent_id=$1 AND sku=$2`,[orderId,sku]);
  if(line.rows[0]?.count!==1)throw new WarehouseError('RETURN_ORDER_LINE_AMBIGUOUS','قلم مرجوعی در سفارش یکتا نیست.',409);
  const ref=returnId+':'+sku;
  const prior=await client.query(`SELECT note FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='reserve' AND reference_type='customer_return_claim' AND reference_id=$2 FOR UPDATE`,[CRM_NATIVE_INVENTORY_BINDING,ref]);
  if(prior.rows.length){
   let meta:any={};try{meta=JSON.parse(String(prior.rows[0].note||''));}catch{}
   const exact=await client.query<{ok:boolean}>(`SELECT $1::numeric=$2::numeric AS ok`,[meta.quantity,quantity]);
   if(meta.orderId!==orderId||meta.contactId!==contactId||exact.rows[0]?.ok!==true)throw new WarehouseError('RETURN_CLAIM_CONFLICT','شناسه درخواست مرجوعی با اطلاعات دیگری ثبت شده است.',409);
   continue;
  }
  const delivered=await client.query<{quantity:string}>(`SELECT COALESCE(SUM((note::jsonb->>'deliveredQuantity')::numeric),0)::text AS quantity FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND note::jsonb->>'orderId'=$2 AND note::jsonb->>'contactId'=$3 AND note::jsonb->>'sku'=$4`,[CRM_NATIVE_INVENTORY_BINDING,orderId,contactId,sku]);
  const returned=await client.query<{quantity:string}>(`SELECT COALESCE(SUM(quantity_delta),0)::text AS quantity FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='return' AND reference_type='customer_return' AND note::jsonb->>'orderId'=$2 AND note::jsonb->>'contactId'=$3 AND note::jsonb->>'sku'=$4`,[CRM_NATIVE_INVENTORY_BINDING,orderId,contactId,sku]);
  const claims=await client.query<{quantity:string}>(`SELECT COALESCE(SUM((claim.note::jsonb->>'quantity')::numeric),0)::text AS quantity FROM crm.inventory_stock_ledger claim WHERE claim.source_binding=$1 AND claim.event_type='reserve' AND claim.reference_type='customer_return_claim' AND claim.note::jsonb->>'orderId'=$2 AND claim.note::jsonb->>'contactId'=$3 AND claim.note::jsonb->>'sku'=$4 AND NOT EXISTS(SELECT 1 FROM crm.inventory_stock_ledger release WHERE release.source_binding=claim.source_binding AND release.event_type='release' AND release.reference_type='customer_return_claim' AND release.reference_id=claim.reference_id)`,[CRM_NATIVE_INVENTORY_BINDING,orderId,contactId,sku]);
  const allowed=await client.query<{ok:boolean}>(`SELECT $1::numeric-$2::numeric-$3::numeric >= $4::numeric AS ok`,[delivered.rows[0].quantity,returned.rows[0].quantity,claims.rows[0].quantity,quantity]);
  if(allowed.rows[0]?.ok!==true)throw new WarehouseError('RETURN_QUANTITY_EXCEEDED','مقدار درخواست از تحویل قطعی باقی‌مانده پس از رزرو سایر درخواست‌ها بیشتر است.',409);
  if(input.fullReturn){const fullyDelivered=await client.query<{ok:boolean}>(`SELECT $1::numeric=$2::numeric AS ok`,[delivered.rows[0].quantity,line.rows[0].quantity]);
   const exact=await client.query<{ok:boolean}>(`SELECT $1::numeric-$2::numeric-$3::numeric = $4::numeric AS ok`,[delivered.rows[0].quantity,returned.rows[0].quantity,claims.rows[0].quantity,quantity]);
   if(fullyDelivered.rows[0]?.ok!==true||exact.rows[0]?.ok!==true)throw new WarehouseError('RETURN_FULL_QUANTITY_REQUIRED','مرجوعی کامل فقط پس از تحویل تمام اقلام سفارش و برای تمام مقدار باقی‌مانده مجاز است.',409);}
  await insertLedger(client,{sku,locationId:null,warehouseName:'رزرو درخواست مرجوعی',eventType:'reserve',delta:'0',referenceType:'customer_return_claim',referenceId:ref,
   actorUserId:input.actorUserId,actorName:input.actorName,reason:'رزرو مقدار مرجوعی '+returnId,note:JSON.stringify({returnId,orderId,contactId,sku,quantity})});
 }
 return {returnId,orderId,contactId,claimed:true};
}

export async function releaseCustomerReturnClaim(client:SqlClient,input:{returnId:string;orderId:string;contactId:string;items:{sku:string;quantity:unknown}[];actorUserId:string;actorName:string;reason:string}){
 for(const item of [...input.items].sort((a,b)=>String(a.sku).localeCompare(String(b.sku)))){
  const sku=validateSku(String(item.sku));await lockSku(client,sku);const referenceId=input.returnId+':'+sku;
  const claim=await client.query(`SELECT id FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='reserve' AND reference_type='customer_return_claim' AND reference_id=$2`,[CRM_NATIVE_INVENTORY_BINDING,referenceId]);
  if(!claim.rows.length)continue;
  const released=await client.query(`SELECT id FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='release' AND reference_type='customer_return_claim' AND reference_id=$2`,[CRM_NATIVE_INVENTORY_BINDING,referenceId]);
  if(released.rows.length)continue;
  await insertLedger(client,{sku,locationId:null,warehouseName:'آزادسازی درخواست مرجوعی',eventType:'release',delta:'0',referenceType:'customer_return_claim',referenceId,
   actorUserId:input.actorUserId,actorName:input.actorName,reason:input.reason,note:JSON.stringify({returnId:input.returnId,orderId:input.orderId,contactId:input.contactId,sku})});
 }
 return {returnId:input.returnId,released:true};
}

export async function listCurrentSepidarProducts(client:SqlClient,q=''){
 const source=await client.query(`SELECT c.source_binding,c.generation::text AS generation FROM crm.sepidyar_v1_sync_config c JOIN crm.sepidyar_v1_sync_resource_state s ON s.source_binding=c.source_binding AND s.resource='products' AND s.generation=c.generation AND s.state='ok' WHERE c.id=1 AND c.enabled=true AND c.state='ok' AND 'products'=ANY(c.resources)`);
 if(!source.rows[0])throw new WarehouseError('SEPIDAR_PRODUCT_CATALOG_UNAVAILABLE','فهرست معتبر کالا از سپیدار در دسترس نیست.',503);
 const binding=source.rows[0].source_binding,generation=String(source.rows[0].generation);
 const result=await client.query(`SELECT external_id::text AS item_ref,code,title,unit_title,read_at FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2 AND is_active=true AND sellable=true AND ($3::text='' OR code ILIKE '%'||$3||'%' OR title ILIKE '%'||$3||'%') ORDER BY code,title,external_id LIMIT 200`,[binding,generation,q.trim()]);
 return {generation,readAt:result.rows[0]?.read_at??null,items:result.rows};
}
export async function receiveCustomerReturn(client:SqlClient,input:{
 returnId:string;orderId:string;contactId:string;items:{sku:string;quantity:unknown}[];actorUserId:string;actorName:string;
}){
 const returnId=requireText(input.returnId,'RETURN_ID_REQUIRED','شناسه مرجوعی الزامی است.');
 const contactId=requireText(input.contactId,'RETURN_CONTACT_REQUIRED','شناسه مشتری برای دریافت مرجوعی الزامی است.');
 const orderId=requireText(input.orderId,'RETURN_ORDER_REQUIRED','سفارش مرجع مرجوعی الزامی است.');
 if(!input.items.length)throw new WarehouseError('RETURN_ITEMS_REQUIRED','مرجوعی باید حداقل یک قلم داشته باشد.',422);
 const source=await client.query(`SELECT c.source_binding,c.generation::text AS generation FROM crm.sepidyar_v1_sync_config c
  JOIN crm.sepidyar_v1_sync_resource_state s ON s.source_binding=c.source_binding AND s.resource='products'
   AND s.generation=c.generation AND s.state='ok'
  WHERE c.id=1 AND c.enabled=true AND c.state='ok' AND 'products'=ANY(c.resources) FOR SHARE OF c,s`);
 if(!source.rows[0])throw new WarehouseError('SEPIDAR_PRODUCT_CATALOG_UNAVAILABLE','فهرست معتبر کالا از سپیدار در دسترس نیست؛ دریافت مرجوعی متوقف شد.',503);
 const binding=source.rows[0].source_binding,generation=String(source.rows[0].generation);
 const seen=new Set<string>(),results:any[]=[];
 for(const raw of [...input.items].sort((a,b)=>String(a.sku).localeCompare(String(b.sku)))){
  const sku=validateSku(String(raw.sku||'')),quantity=decimalText(raw.quantity,false);
  if(seen.has(sku))throw new WarehouseError('RETURN_DUPLICATE_SKU','هر SKU باید فقط یک‌بار در اقلام مرجوعی ثبت شود.',422);
  seen.add(sku);
  await lockSku(client,sku);
  const official=await client.query(`SELECT external_id FROM crm.sepidyar_v1_products
    WHERE source_binding=$1 AND generation=$2 AND code=$3 ORDER BY external_id`,[binding,generation,sku]);
  if(official.rows.length!==1)throw new WarehouseError(official.rows.length?'SEPIDAR_ITEM_CODE_AMBIGUOUS':'SEPIDAR_ITEM_NOT_FOUND','کد کالای مرجوعی باید در فهرست فعلی سپیدار یکتا باشد.',409);
  const referenceId=returnId+':'+sku;
  const prior=await client.query(`SELECT id,quantity_delta::text,note FROM crm.inventory_stock_ledger
    WHERE source_binding=$1 AND reference_type='customer_return' AND reference_id=$2 FOR UPDATE`,[CRM_NATIVE_INVENTORY_BINDING,referenceId]);
  const digest=createHash('sha256').update(referenceId).digest('hex').slice(0,24);
  const reservationCode='QTN-CR-'+digest;
  if(prior.rows.length){
   if(prior.rows.length!==1)throw new WarehouseError('RETURN_RECEIPT_CONFLICT','شناسه مرجوعی برای این قلم بیش از یک رسید دارد؛ تکمیل متوقف شد.',409);
   let priorNote:any={};
   try{priorNote=typeof prior.rows[0].note==='string'?JSON.parse(prior.rows[0].note):prior.rows[0].note||{};}catch{priorNote={};}
   const exactQuantity=await client.query<{matches:boolean}>(`SELECT $1::numeric=$2::numeric AS matches`,[prior.rows[0].quantity_delta,quantity]);
   if(priorNote.contactId!==contactId||priorNote.orderId!==orderId||exactQuantity.rows[0]?.matches!==true)
    throw new WarehouseError('RETURN_RECEIPT_CONFLICT','شناسه مرجوعی قبلاً برای مشتری یا مقدار دیگری ثبت شده است.',409);
   const hold=await client.query(`SELECT id,quantity_reserved::text,status FROM crm.inventory_reservations WHERE source_binding=$1 AND reservation_code=$2`,[CRM_NATIVE_INVENTORY_BINDING,reservationCode]);
   if(hold.rows.length!==1||Number(hold.rows[0].quantity_reserved)!==Number(quantity))throw new WarehouseError('RETURN_QUARANTINE_MISSING','رسید قبلی بدون رزرو قرنطینه کامل است؛ بررسی مدیریتی لازم است.',409);
   results.push({sku,quantity:Number(quantity),ledgerId:Number(prior.rows[0].id),quarantineId:hold.rows[0].id,deduplicated:true});
   continue;
  }
  const claimRef=returnId+':'+sku;
  const claim=await client.query<{note:string}>(`SELECT note FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='reserve' AND reference_type='customer_return_claim' AND reference_id=$2 FOR UPDATE`,[CRM_NATIVE_INVENTORY_BINDING,claimRef]);
  if(claim.rows.length!==1)throw new WarehouseError('RETURN_CLAIM_REQUIRED','درخواست مرجوعی باید پیش از دریافت، مقدار تحویل‌شده را رزرو کرده باشد.',409);
  let claimMeta:any={};try{claimMeta=JSON.parse(String(claim.rows[0].note||''));}catch{}
  const claimQty=await client.query<{ok:boolean}>(`SELECT $1::numeric=$2::numeric AS ok`,[claimMeta.quantity,quantity]);
  if(claimMeta.returnId!==returnId||claimMeta.orderId!==orderId||claimMeta.contactId!==contactId||claimQty.rows[0]?.ok!==true)
   throw new WarehouseError('RETURN_CLAIM_CONFLICT','رزرو مرجوعی با مشتری، سفارش یا مقدار رسید تطبیق ندارد.',409);
  const delivered=await client.query<{quantity:string}>(`SELECT COALESCE(SUM((note::jsonb->>'deliveredQuantity')::numeric),0)::text AS quantity FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND note::jsonb->>'orderId'=$2 AND note::jsonb->>'contactId'=$3 AND note::jsonb->>'sku'=$4`,[CRM_NATIVE_INVENTORY_BINDING,orderId,contactId,sku]);
  const returned=await client.query<{quantity:string}>(`SELECT COALESCE(SUM(quantity_delta),0)::text AS quantity FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='return' AND reference_type='customer_return' AND note::jsonb->>'orderId'=$2 AND note::jsonb->>'contactId'=$3 AND note::jsonb->>'sku'=$4`,[CRM_NATIVE_INVENTORY_BINDING,orderId,contactId,sku]);
  const otherClaims=await client.query<{quantity:string}>(`SELECT COALESCE(SUM((claim.note::jsonb->>'quantity')::numeric),0)::text AS quantity FROM crm.inventory_stock_ledger claim WHERE claim.source_binding=$1 AND claim.event_type='reserve' AND claim.reference_type='customer_return_claim' AND claim.note::jsonb->>'orderId'=$2 AND claim.note::jsonb->>'contactId'=$3 AND claim.note::jsonb->>'sku'=$4 AND claim.reference_id<>$5 AND NOT EXISTS(SELECT 1 FROM crm.inventory_stock_ledger release WHERE release.source_binding=claim.source_binding AND release.event_type='release' AND release.reference_type='customer_return_claim' AND release.reference_id=claim.reference_id)`,[CRM_NATIVE_INVENTORY_BINDING,orderId,contactId,sku,claimRef]);
  const allowed=await client.query<{ok:boolean}>(`SELECT $1::numeric-$2::numeric-$3::numeric >= $4::numeric AS ok`,[delivered.rows[0].quantity,returned.rows[0].quantity,otherClaims.rows[0].quantity,quantity]);
  if(allowed.rows[0]?.ok!==true)throw new WarehouseError('RETURN_QUANTITY_EXCEEDED','مقدار مرجوعی از تحویل قطعی باقی‌مانده پس از احتساب سایر درخواست‌ها بیشتر است.',409);
  const ledger=await insertLedger(client,{sku,locationId:null,warehouseName:'قرنطینه مرجوعی مشتری',eventType:'return',delta:quantity,referenceType:'customer_return',referenceId,actorUserId:input.actorUserId,actorName:input.actorName,reason:'دریافت مرجوعی مشتری '+returnId,note:JSON.stringify({returnId,orderId,contactId,sku,customerReturn:true,quarantine:true})});
  const reservationId='rsv-cr-'+digest;
  const hold=await client.query(`INSERT INTO crm.inventory_reservations(id,source_binding,reservation_code,order_id,contact_id,sku,location_id,
    quantity_reserved,status,reserved_by_user_id,reserved_by_name,reserved_at,expires_at,note)
    VALUES($1,$2,$3,NULL,$4,$5,NULL,$6::numeric,'active',$7,$8,now(),NULL,$9)
    ON CONFLICT(source_binding,reservation_code) DO NOTHING
    RETURNING id,quantity_reserved::text,status`,
    [reservationId,CRM_NATIVE_INVENTORY_BINDING,reservationCode,contactId,sku,quantity,input.actorUserId,input.actorName,
      'quarantine:v2:'+JSON.stringify({kind:'customer_return',returnId,reason:'دریافت مرجوعی؛ در انتظار بازرسی'})]);
  if(hold.rows.length!==1)throw new WarehouseError('RETURN_QUARANTINE_CREATE_FAILED','رزرو قرنطینه مرجوعی ایجاد نشد.',503);
  await insertLedger(client,{sku,locationId:null,warehouseName:'آزادسازی رزرو مرجوعی',eventType:'release',delta:'0',referenceType:'customer_return_claim',referenceId:claimRef,
   actorUserId:input.actorUserId,actorName:input.actorName,reason:'دریافت مرجوعی ثبت شد؛ رزرو درخواست مصرف شد',note:JSON.stringify({returnId,orderId,contactId,sku})});
  results.push({sku,quantity:Number(quantity),ledgerId:ledger.id,quarantineId:hold.rows[0].id,deduplicated:false});
 }
 return {returnId,contactId,items:results,receivedAt:new Date().toISOString()};
}

export async function readCustomerReturnReceipt(client:SqlClient,input:{returnId:string;items:{sku:string;quantity:unknown}[]}) {
 const returnId=requireText(input.returnId,'RETURN_ID_REQUIRED','شناسه مرجوعی الزامی است.');
 if(!input.items.length)throw new WarehouseError('RETURN_ITEMS_REQUIRED','مرجوعی باید حداقل یک قلم داشته باشد.',422);
 const seen=new Set<string>(),items:any[]=[];
 let found=0,receivedAt:string|null=null;
 for(const raw of input.items){
  const sku=validateSku(String(raw.sku||'')),quantity=decimalText(raw.quantity,false);
  if(seen.has(sku))throw new WarehouseError('RETURN_DUPLICATE_SKU','هر SKU باید فقط یک‌بار در اقلام مرجوعی ثبت شود.',422);
  seen.add(sku);
  const referenceId=returnId+':'+sku;
  const digest=createHash('sha256').update(referenceId).digest('hex').slice(0,24);
  const ledger=await client.query(`SELECT id,quantity_delta::text AS quantity_delta,created_at FROM crm.inventory_stock_ledger
    WHERE source_binding=$1 AND reference_type='customer_return' AND reference_id=$2 ORDER BY id`,
    [CRM_NATIVE_INVENTORY_BINDING,referenceId]);
  const holds=await client.query(`SELECT id,quantity_reserved::text AS quantity_reserved,note,status FROM crm.inventory_reservations
    WHERE source_binding=$1 AND reservation_code=$2 ORDER BY id`,
    [CRM_NATIVE_INVENTORY_BINDING,'QTN-CR-'+digest]);
  if(!ledger.rows.length)continue;
  found++;
  if(ledger.rows.length!==1||holds.rows.length!==1)
   throw new WarehouseError('RETURN_RECEIPT_EVIDENCE_INCOMPLETE','رسید مرجوعی یا رزرو قرنطینه یکتا و کامل نیست؛ تکمیل متوقف شد.',409);
  const exact=await client.query<{ledger_matches:boolean;hold_matches:boolean}>(`SELECT
    $1::numeric=$2::numeric AS ledger_matches,$3::numeric=$2::numeric AS hold_matches`,
    [ledger.rows[0].quantity_delta,quantity,holds.rows[0].quantity_reserved]);
  if(exact.rows[0]?.ledger_matches!==true||exact.rows[0]?.hold_matches!==true)
   throw new WarehouseError('RETURN_RECEIPT_QUANTITY_CONFLICT','مقدار رسید و قرنطینه با قلم مرجوعی منطبق نیست.',409);
  let metadata:any={};
  try{const note=String(holds.rows[0].note||'');if(!note.startsWith('quarantine:v2:'))throw new Error('invalid quarantine note');metadata=JSON.parse(note.slice('quarantine:v2:'.length));}catch{
   throw new WarehouseError('RETURN_QUARANTINE_EVIDENCE_INVALID','مدرک قرنطینه مرجوعی معتبر نیست.',409);
  }
  if(metadata.kind!=='customer_return'||metadata.returnId!==returnId)
   throw new WarehouseError('RETURN_QUARANTINE_EVIDENCE_INVALID','رزرو قرنطینه به این مرجوعی متصل نیست.',409);
  const at=new Date(ledger.rows[0].created_at).toISOString();
  if(!receivedAt||at<receivedAt)receivedAt=at;
  items.push({sku,quantity:Number(quantity),ledgerId:Number(ledger.rows[0].id),quarantineId:String(holds.rows[0].id)});
 }
 if(found===0)return null;
 if(found!==input.items.length||items.length!==input.items.length)
  throw new WarehouseError('RETURN_RECEIPT_EVIDENCE_INCOMPLETE','رسید همه اقلام مرجوعی در دفتر انبار ثبت نشده است؛ تکمیل متوقف شد.',409);
 if(!receivedAt)throw new WarehouseError('RETURN_RECEIPT_TIMESTAMP_MISSING','زمان معتبر ثبت دریافت مرجوعی پیدا نشد.',409);
 return {returnId,receivedAt,items};
}

export async function listQuarantineHolds(client:SqlClient){
 const r=await client.query(`SELECT id,reservation_code,sku,location_id,quantity_reserved::text AS quantity_reserved,status,reserved_by_name,reserved_at,note FROM crm.inventory_reservations WHERE source_binding=$1 AND status='active' AND note LIKE 'quarantine:%' ORDER BY reserved_at DESC LIMIT 500`,[CRM_NATIVE_INVENTORY_BINDING]);
 return r.rows;
}
export async function createQuarantineHold(client:SqlClient,input:{
 sku:string;quantity:unknown;locationId?:string|null;reason:string;referenceId?:string|null;
 kind?:'manual'|'supplier_return';supplierName?:string|null;supplierReference?:string|null;
 actorUserId:string;actorName:string;
}){
 const sku=validateSku(input.sku),quantity=decimalText(input.quantity,false),reason=requireText(input.reason,'QUARANTINE_REASON_REQUIRED','علت قرنطینه الزامی است.');
 if(reason.length>500)throw new WarehouseError('QUARANTINE_REASON_TOO_LONG','علت قرنطینه حداکثر ۵۰۰ نویسه است.',422);
 const kind=input.kind||'manual';
 const supplierName=String(input.supplierName||'').trim(),supplierReference=String(input.supplierReference||'').trim();
 if(kind==='supplier_return'&&(!supplierName||!supplierReference))throw new WarehouseError('SUPPLIER_RETURN_REFERENCE_REQUIRED','نام تأمین‌کننده و شماره مرجع خرید/فاکتور الزامی است.',422);
 if(kind==='supplier_return')await assertCurrentSepidarSku(client,sku);
 const referenceId=String(input.referenceId||createHash('sha256').update(sku+reason).digest('hex').slice(0,20));
 const digest=createHash('sha256').update([referenceId,sku,kind].join('\\0')).digest('hex').slice(0,24);
 const note='quarantine:v2:'+JSON.stringify({kind,referenceId,reason,supplierName:kind==='supplier_return'?supplierName:undefined,supplierReference:kind==='supplier_return'?supplierReference:undefined});
 return createReservation(client,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:'QTN-'+digest,sku,quantity,locationId:input.locationId??null,note,reservedByUserId:input.actorUserId,reservedByName:input.actorName});
}
export async function resolveQuarantineHold(client:SqlClient,input:{id:string;action:'release'|'return';reason:string;actorUserId:string;actorName:string}){
 const reason=requireText(input.reason,'QUARANTINE_RESOLUTION_REASON_REQUIRED','علت تعیین تکلیف قرنطینه الزامی است.');
 if(reason.length>500)throw new WarehouseError('QUARANTINE_REASON_TOO_LONG','علت تعیین تکلیف حداکثر ۵۰۰ نویسه است.',422);
 const found=await client.query(`SELECT sku,quantity_reserved::text,note,status FROM crm.inventory_reservations WHERE id=$1 AND source_binding=$2 FOR UPDATE`,[input.id,CRM_NATIVE_INVENTORY_BINDING]);
 const hold=found.rows[0];
 if(!hold||!String(hold.note||'').startsWith('quarantine:'))throw new WarehouseError('QUARANTINE_NOT_FOUND','رزرو قرنطینه پیدا نشد.',404);
 if(hold.status!=='active')throw new WarehouseError('QUARANTINE_NOT_ACTIVE','قرنطینه قبلاً تعیین تکلیف شده است.',409);
 await lockSku(client,hold.sku);
 if(input.action==='return'){
  let metadata:any={};
  try{if(String(hold.note||'').startsWith('quarantine:v2:'))metadata=JSON.parse(String(hold.note).slice('quarantine:v2:'.length));}catch{}
  if(metadata.kind!=='supplier_return'||!metadata.supplierName||!metadata.supplierReference)
   throw new WarehouseError('SUPPLIER_RETURN_METADATA_REQUIRED','برای برگشت به تأمین‌کننده، پرونده باید با نام تأمین‌کننده و مرجع خرید ثبت شده باشد.',409);
  const balance=await physicalAndReserved(client,hold.sku);
  const enough=await client.query('SELECT ($1::numeric - $2::numeric) >= ($3::numeric - $2::numeric) AS allowed',
   [balance.physical,hold.quantity_reserved,balance.reserved]);
  if(enough.rows[0]?.allowed!==true)throw new WarehouseError('QUARANTINE_RETURN_STOCK_INVALID','برگشت به تأمین‌کننده باعث نقض رزروهای فعال دیگر می‌شود؛ ابتدا وضعیت رزروها را بررسی کنید.',409);
  await insertLedger(client,{sku:hold.sku,locationId:null,warehouseName:'انبار قرنطینه',eventType:'return',delta:'-'+hold.quantity_reserved,referenceType:'supplier_return',referenceId:String(metadata.referenceId||input.id),actorUserId:input.actorUserId,actorName:input.actorName,reason,note:JSON.stringify({supplierName:metadata.supplierName,supplierReference:metadata.supplierReference,quarantineId:input.id,originalReason:metadata.reason})});
 }
 await releaseReservation(client,input.id,{userId:input.actorUserId,reason});
 return {id:input.id,sku:hold.sku,quantity:hold.quantity_reserved,action:input.action,status:'resolved'};
}
