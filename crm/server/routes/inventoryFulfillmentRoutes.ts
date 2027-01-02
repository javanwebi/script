import { Router } from 'express';
import { databaseEnabled, transaction } from '../../../server/db/connection.ts';
import { CRM_NATIVE_INVENTORY_BINDING } from '../inventoryReservationService.ts';
import {orderFinancialEvidence} from '../orderFinancialEvidence.ts';
import {hasFinancialClearance,assertOrderStatusTransition,OrderWorkflowError} from '../orderWorkflow.ts';
import {notifyRealtimeEvent} from '../realtimeEventService.ts';
import {createOfficialStockCommitment,releaseOfficialStockCommitment,OfficialCommitmentError} from '../officialStockCommitmentService.ts';
import {createPendingExitCheck,createReceipt,listReceipts,createDiscrepancy,resolveDiscrepancy,listDiscrepancies,listQuarantineHolds,createQuarantineHold,resolveQuarantineHold,listCurrentSepidarProducts,readShipmentExitLines,dispatchShipment,recordShipmentDelivery,WarehouseError} from '../warehouseService.ts';
import crypto from 'crypto';
import {
  appendCustomerEventInDb,
  appendSecurityAuditLogInDb,
  crmRepo,
  formatJalaliDate,
  formatPersianDateTime,
  InventoryDiscrepancyRecord,
  InventoryLocationRecord,
  InventoryReceiptItemRecord,
  InventoryReceiptRecord,
  InventoryReservationItemRecord,
  InventoryReservationRecord,
  InventoryStockLedgerRecord,
  OrderFulfillmentTaskRecord,
  ProductApprovalHistoryRecord,
  ProductCreationRequestRecord,
  StockCountItemRecord,
  StockCountSessionRecord,
  WarehouseExitCheckRecord,
  FulfillmentTaskItemRecord,
} from '../db.ts';
import {
  filterRecordsByDataScope,
  hasStaffPermission,
  requirePermission,
  requireStaffAuth,
} from '../auth.ts';

function visibleWarehouseOrderIds(req: any): Set<string> {
  const ctx = req.staffAuth!;
  const db = crmRepo.read();
  const contactIds = new Set(
    filterRecordsByDataScope(ctx, db.contacts, db)
      .filter(contact => !contact.isArchived)
      .map(contact => String(contact.id))
  );
  return new Set(
    filterRecordsByDataScope(ctx, db.orders, db)
      .filter(order => Boolean(order.contactId) && contactIds.has(String(order.contactId)))
      .map(order => String(order.id))
  );
}

function visibleWarehouseContactIds(req: any): Set<string> {
  const ctx = req.staffAuth!;
  const db = crmRepo.read();
  return new Set(
    filterRecordsByDataScope(ctx, db.contacts, db)
      .filter(contact => !contact.isArchived)
      .map(contact => String(contact.id))
  );
}

function auditWarehouseAction(ctx:any,action:string,entityId:string,details:string){
  crmRepo.update(d=>appendSecurityAuditLogInDb(d,{userId:ctx.user.id,userName:ctx.user.fullName,action,module:'inventory',entityId,status:'success',details}));
}

function nowIso(): string {
  return new Date().toISOString();
}

function requireInventoryDatabase(_req: any, res: any, next: any) {
  if (!databaseEnabled()) {
    return res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED', error: 'عملیات انبار فقط با پایگاه داده عملیاتی PostgreSQL مجاز است.' });
  }
  next();
}

/**
 * Calculate current physical stock for a SKU at a location.
 * Physical stock = sum of all ledger events (receipts add, reserves subtract, releases add, etc.)
 */
export function calculatePhysicalStock(db: any, sku: string, location_id?: string): number {
  const events = db.inventoryStockLedger.filter(
    (e: InventoryStockLedgerRecord) => e.sku === sku && (!location_id || e.location_id === location_id)
  );
  return events.reduce((sum, e) => sum + e.quantity_delta, 0);
}

/**
 * Calculate active reservations for a SKU at a location.
 * Only counts reservations with status 'active' that haven't expired.
 */
export function calculateActiveReservations(db: any, sku: string, location_id?: string): number {
  const now = new Date().toISOString();
  return db.inventoryReservations
    .filter(
      (r: InventoryReservationRecord) =>
        r.sku === sku &&
        r.status === 'active' &&
        (!location_id || r.location_id === location_id) &&
        (!r.expires_at || new Date(r.expires_at) > new Date(now))
    )
    .reduce((sum, r) => sum + r.quantity_reserved, 0);
}

/**
 * Calculate sellable stock = physical stock - active reservations.
 * Never negative.
 */
export function calculateSellableStock(db: any, sku: string, location_id?: string): number {
  const physical = calculatePhysicalStock(db, sku, location_id);
  const reserved = calculateActiveReservations(db, sku, location_id);
  return Math.max(0, physical - reserved);
}

/**
 * Expire any active reservations past their expiry date.
 * Returns the SKUs affected so callers can refresh.
 */
export function expireStaleReservations(db: any): string[] {
  const now = new Date().toISOString();
  const expiredSkus = new Set<string>();
  for (const r of db.inventoryReservations) {
    if (r.status === 'active' && r.expires_at && new Date(r.expires_at) <= new Date(now)) {
      r.status = 'expired';
      r.released_at = now;
      r.release_reason = 'انقضای خودکار رزرو';
      // NOTE: Expiry is a logical hold removal, not a physical stock movement.
      // Reservations never deducted physical stock, so no ledger entry is needed.
      expiredSkus.add(r.sku);
    }
  }
  return Array.from(expiredSkus);
}

export function createInventoryFulfillmentRouter(): Router {
  const router = Router();

  // Production startup is already gated to the adopted PostgreSQL backend.
  // Keep local/test mode usable without weakening the production data boundary.

  // ==================== INVENTORY LOCATIONS ====================
  router.get('/api/crm/inventory/locations', requireStaffAuth, requirePermission('supply', 'view'), requireInventoryDatabase, (_req, res) => {
    const db = crmRepo.read();
    res.json({ ok: true, data: db.inventoryLocations.filter(l => l.is_active) });
  });

  router.post('/api/crm/inventory/locations', requireStaffAuth, requirePermission('supply', 'create'), requireInventoryDatabase, (req, res) => {
    const ctx = req.staffAuth!;
    const { location_code, warehouse_name, zone_name, aisle_name, shelf_name, bin_name, description } = req.body || {};
    if (!location_code || !warehouse_name) {
      return res.status(400).json({ ok: false, error: 'کد مکان و نام انبار الزامی است.' });
    }
    const db = crmRepo.read();
    if (db.inventoryLocations.some(l => l.location_code === location_code)) {
      return res.status(409).json({ ok: false, error: 'کد مکان قبلاً ثبت شده است.' });
    }
    const id = `loc-${crypto.randomUUID()}`;
    const record: InventoryLocationRecord = {
      id,
      location_code,
      warehouse_name,
      zone_name,
      aisle_name,
      shelf_name,
      bin_name,
      description,
      is_active: true,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    crmRepo.update((d) => { d.inventoryLocations.push(record); });
    res.status(201).json({ ok: true, data: record });
  });

  // ==================== STOCK LEDGER ====================
  router.get('/api/crm/inventory/ledger', requireStaffAuth, requirePermission('supply', 'view'), requireInventoryDatabase, (req, res) => {
    const { sku, limit = 100 } = req.query;
    const db = crmRepo.read();
    let list = db.inventoryStockLedger;
    if (sku) list = list.filter(l => l.sku === sku);
    list = list.sort((a: InventoryStockLedgerRecord, b: InventoryStockLedgerRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    res.json({ ok: true, data: list.slice(0, Number(limit)) });
  });

  router.post('/api/crm/inventory/ledger/adjust', requireStaffAuth, requirePermission('supply', 'edit'), requireInventoryDatabase, (req, res) => {
    const ctx = req.staffAuth!;
    const { sku, quantity_delta, reference_type, reference_id, actor_name, reason, note, warehouse_name, location_id } = req.body || {};
    if (!sku || !Number.isFinite(Number(quantity_delta))) {
      return res.status(400).json({ ok: false, error: 'کد کالا و مقدار تغییر نامعتبر است.' });
    }
    const db = crmRepo.read();
    const delta = Number(quantity_delta);
    const latest = db.inventoryStockLedger
      .filter(l => l.sku === sku)
      .sort((a: InventoryStockLedgerRecord, b: InventoryStockLedgerRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
    const currentQty = latest ? latest.quantity_after : 0;
    const newQty = currentQty + delta;
    // Allow negative physical stock for adjustments (e.g. damage write-off),
    // but sellable stock calculation handles the floor at zero.
    const id = `ledger-${crypto.randomUUID()}`;
    const record: InventoryStockLedgerRecord = {
      id: Date.now(),
      sku,
      location_id,
      warehouse_name: warehouse_name || 'انبار مرکزی',
      event_type: 'adjust',
      quantity_delta: delta,
      quantity_after: newQty,
      reference_type,
      reference_id,
      actor_user_id: ctx.user.id,
      actor_name: actor_name || ctx.user.fullName,
      reason,
      note,
      created_at: nowIso(),
    };
    crmRepo.update((d) => {
      d.inventoryStockLedger.push(record as any);
      appendCustomerEventInDb(d, {
        contactId: reference_id || '',
        eventType: 'correspondence',
        title: `تغییر موجودی انبار برای ${sku}`,
        details: reason || `تغییر ${delta} واحد`,
        actor: ctx.user.fullName,
        sourceSystem: 'crm',
      });
    });
    res.status(201).json({ ok: true, data: record });
  });

  // ==================== INVENTORY RECEIPTS ====================
  router.get('/api/crm/inventory/receipts', requireStaffAuth, requirePermission('supply', 'view'), requireInventoryDatabase, (_req,res)=>{transaction(client=>listReceipts(client)).then(data=>res.json({ok:true,data})).catch(()=>res.status(503).json({ok:false,code:'RECEIPT_READ_FAILED'}));});

  router.post('/api/crm/inventory/receipts', requireStaffAuth, requirePermission('supply', 'create'), requireInventoryDatabase, (req,res)=>{const ctx=req.staffAuth!,body=req.body||{};if(!body.receipt_code||!body.warehouse_name||!Array.isArray(body.items)||!body.items.length)return res.status(400).json({ok:false,code:'RECEIPT_FIELDS_REQUIRED'});const id='receipt-'+crypto.randomUUID();transaction(client=>createReceipt(client,{id,receiptCode:String(body.receipt_code),supplierName:body.supplier_name,purchaseReference:body.purchase_reference,warehouseName:String(body.warehouse_name),receiptDate:body.receipt_date,note:body.note,actorUserId:ctx.user.id,actorName:ctx.user.fullName,items:body.items.map((it:any)=>({itemId:'rit-'+crypto.randomUUID(),sku:it.sku,title:it.title,unit:it.unit,expectedQty:it.expected_qty,receivedQty:it.received_qty,unitPriceRial:it.unit_price_rial,conditionNote:it.condition_note,locationId:it.location_id}))})).then(data=>res.status(201).json({ok:true,data})).catch((error:any)=>error instanceof WarehouseError?res.status(error.status).json({ok:false,code:error.code,error:error.message}):res.status(503).json({ok:false,code:'RECEIPT_PERSIST_FAILED'}));});

  // ==================== OFFICIAL SEPIDAR STOCK COMMITMENTS ====================
  // This ledger reserves against the read-only official stock projection. It never writes to Sepidar.
  router.get('/api/crm/inventory/official-commitments', requireStaffAuth, requirePermission('supply', 'view'), requireInventoryDatabase, (req,res) => {
    if(!databaseEnabled())return res.status(503).json({ok:false,code:'INVENTORY_DATABASE_REQUIRED'});
    const allowedContactIds=visibleWarehouseContactIds(req);
    if(!allowedContactIds.size)return res.json({ok:true,data:[]});
    transaction(async client=>{
      const config=await client.query("SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled IS TRUE");
      const binding=String(config.rows[0]?.source_binding||'');
      if(!/^[a-f0-9]{64}$/i.test(binding))throw new OfficialCommitmentError('SEPIDAR_NOT_CONFIGURED','اتصال فعال سپیدار پیدا نشد.',503);
      await client.query("UPDATE crm.official_stock_commitments SET status='expired',released_at=now(),release_reason='expired' WHERE source_binding=$1 AND status='active' AND expires_at<=now()",[binding]);
      const result=await client.query("SELECT id,reservation_code,origin_type,origin_id,contact_id,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title,quantity::text AS quantity,status,expires_at,created_by_name,created_at,released_at,release_reason,linked_document_resource,linked_document_external_id FROM crm.official_stock_commitments WHERE source_binding=$1 ORDER BY created_at DESC LIMIT 500",[binding]);
      return result.rows.filter(row=>allowedContactIds.has(String(row.contact_id||'')));
    }).then(data=>res.json({ok:true,data})).catch(()=>res.status(500).json({ok:false,code:'OFFICIAL_COMMITMENT_READ_FAILED'}));
  });

  router.post('/api/crm/inventory/official-commitments', requireStaffAuth, requirePermission('supply', 'create'), requireInventoryDatabase, (req,res) => {
    if(!databaseEnabled())return res.status(503).json({ok:false,code:'INVENTORY_DATABASE_REQUIRED',error:'رزرو رسمی فقط با PostgreSQL فعال مجاز است.'});
    const ctx=req.staffAuth!,body=req.body||{};
    const {reservation_code,origin_type,origin_id,contact_id,expires_at,lines}=body;
    if(!reservation_code||!origin_type||!origin_id||!contact_id||!expires_at||!Array.isArray(lines)){
      return res.status(400).json({ok:false,code:'OFFICIAL_COMMITMENT_INPUT_INVALID',error:'کد رزرو، منشأ، شناسه پرونده مشتری، اعتبار و اقلام الزامی است.'});
    }
    const allowedContactIds=visibleWarehouseContactIds(req);
    if(!allowedContactIds.has(String(contact_id)))return res.status(404).json({ok:false,code:'OFFICIAL_COMMITMENT_CUSTOMER_NOT_FOUND'});
    transaction(async client=>{
      const config=await client.query("SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled IS TRUE");
      const binding=String(config.rows[0]?.source_binding||'');
      if(!/^[a-f0-9]{64}$/i.test(binding))throw new OfficialCommitmentError('SEPIDAR_NOT_CONFIGURED','اتصال فعال سپیدار پیدا نشد.',503);
      return createOfficialStockCommitment(client,{binding,reservationCode:String(reservation_code),originType:origin_type,originId:String(origin_id),contactId:contact_id?String(contact_id):null,expiresAt:String(expires_at),createdByUserId:ctx.user.id,createdByName:ctx.user.fullName,lines});
    }).then(data=>res.status(201).json({ok:true,data})).catch((error:any)=>{
      if(error instanceof OfficialCommitmentError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      if(error?.code==='23505')return res.status(409).json({ok:false,code:'OFFICIAL_COMMITMENT_DUPLICATE',error:'این کد رزرو برای همین اقلام قبلاً ثبت شده است.'});
      return res.status(500).json({ok:false,code:'OFFICIAL_COMMITMENT_CREATE_FAILED',error:'ثبت رزرو در پایگاه داده انجام نشد.'});
    });
  });

  router.patch('/api/crm/inventory/official-commitments/:id/release', requireStaffAuth, requirePermission('supply', 'edit'), requireInventoryDatabase, (req,res) => {
    if(!databaseEnabled())return res.status(503).json({ok:false,code:'INVENTORY_DATABASE_REQUIRED'});
    const ctx=req.staffAuth!,reason=String(req.body?.reason||'').trim();
    if(reason.length<3||reason.length>500)return res.status(400).json({ok:false,code:'OFFICIAL_COMMITMENT_REASON_REQUIRED',error:'علت آزادسازی باید بین ۳ تا ۵۰۰ نویسه باشد.'});
    const allowedContactIds=visibleWarehouseContactIds(req);
    transaction(async client=>{
      const config=await client.query("SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled IS TRUE");
      const binding=String(config.rows[0]?.source_binding||'');
      if(!/^[a-f0-9]{64}$/i.test(binding))throw new OfficialCommitmentError('SEPIDAR_NOT_CONFIGURED','اتصال فعال سپیدار پیدا نشد.',503);
      const commitment=await client.query("SELECT contact_id FROM crm.official_stock_commitments WHERE id=$1 AND source_binding=$2 AND status='active' LIMIT 1",[String(req.params.id),binding]);
      if(!commitment.rows[0]||!allowedContactIds.has(String(commitment.rows[0].contact_id||'')))throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','رزرو فعال پیدا نشد.',404);
      return releaseOfficialStockCommitment(client,{binding,id:String(req.params.id),actorUserId:ctx.user.id,reason});
    }).then(data=>res.json({ok:true,data})).catch((error:any)=>{
      if(error instanceof OfficialCommitmentError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      return res.status(500).json({ok:false,code:'OFFICIAL_COMMITMENT_RELEASE_FAILED',error:'آزادسازی رزرو در پایگاه داده انجام نشد.'});
    });
  });

  // ==================== ORDER FULFILLMENT TASKS ====================
  router.get('/api/crm/fulfillment/tasks', requireStaffAuth, requirePermission('shipping', 'view'), requireInventoryDatabase, (req, res) => {
    const db = crmRepo.read();
    const visibleOrderIds = visibleWarehouseOrderIds(req);
    const rows = db.orderFulfillmentTasks
      .filter(task => visibleOrderIds.has(String(task.order_id)))
      .sort((a: OrderFulfillmentTaskRecord, b: OrderFulfillmentTaskRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    res.json({ ok: true, data: rows });
  });

  router.post('/api/crm/fulfillment/tasks', requireStaffAuth, requirePermission('shipping', 'create'), requireInventoryDatabase, (req, res) => {
    const ctx = req.staffAuth!;
    const { task_code, order_id, contact_id, assigned_to_name, priority } = req.body || {};
    if (typeof task_code !== 'string' || !/^[A-Za-z0-9._-]{3,80}$/.test(task_code.trim()) || !order_id) {
      return res.status(400).json({ ok: false, error: 'کد معتبر کار و شماره سفارش الزامی است.' });
    }
    const db = crmRepo.read();
    const visibleOrderIds = visibleWarehouseOrderIds(req);
    const order = db.orders.find(item => item.id === String(order_id) && visibleOrderIds.has(String(item.id)));
    if (!order || !['confirmed','in_progress'].includes(order.status) || !order.contactId) {
      return res.status(404).json({ ok: false, code: 'FULFILLMENT_ORDER_NOT_FOUND', error: 'سفارش تأییدشده و قابل دسترسی برای کاربر پیدا نشد.' });
    }
    const contact = db.contacts.find(item => item.id === order.contactId);
    if (!contact || contact.isArchived || (contact_id && String(contact_id) !== order.contactId)) {
      return res.status(409).json({ ok: false, code: 'FULFILLMENT_CUSTOMER_MISMATCH', error: 'پرونده مشتری سفارش معتبر نیست.' });
    }
    if (!['low','normal','high','urgent'].includes(String(priority || 'normal'))) {
      return res.status(400).json({ ok: false, code: 'FULFILLMENT_PRIORITY_INVALID' });
    }
    if (db.orderFulfillmentTasks.some(t => t.task_code === task_code.trim())) {
      return res.status(409).json({ ok: false, error: 'کد کار قبلاً ثبت شده است.' });
    }
    const id = `fulfill-${crypto.randomUUID()}`;
    const now = nowIso();
    const record: OrderFulfillmentTaskRecord = {
      id,
      task_code: task_code.trim(),
      order_id: String(order_id),
      contact_id: order.contactId,
      assigned_to_name,
      status: 'new',
      priority: priority || 'normal',
      created_by_user_id: ctx.user.id,
      created_by_name: ctx.user.fullName,
      created_at: now,
      updated_at: now,
    };
    crmRepo.update((d) => { d.orderFulfillmentTasks.push(record); });
    res.status(201).json({ ok: true, data: record });
  });

  router.patch('/api/crm/fulfillment/tasks/:id', requireStaffAuth, requirePermission('shipping', 'edit'), requireInventoryDatabase, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const visibleOrderIds = visibleWarehouseOrderIds(req);
    const target = db.orderFulfillmentTasks.find(t => t.id === req.params.id && visibleOrderIds.has(String(t.order_id)));
    if (!target) return res.status(404).json({ ok: false, error: 'کار تکمیل سفارش یافت نشد.' });
    const { status, assigned_to_name, priority, started_at, completed_at } = req.body || {};
    const validTransitions: Record<string, string[]> = {
      new: ['assigned', 'cancelled'],
      assigned: ['picking', 'cancelled'],
      picking: ['quality_check', 'cancelled'],
      quality_check: ['ready_for_shipping', 'cancelled'],
      ready_for_shipping: ['shipped', 'cancelled'],
      shipped: ['completed'],
      completed: [],
      cancelled: [],
    };
    if (status && status !== target.status && !(validTransitions[target.status] || []).includes(status)) {
      return res.status(409).json({ ok: false, error: `تغییر وضعیت از «${target.status}» به «${status}» مجاز نیست.` });
    }
    if (priority !== undefined && !['low','normal','high','urgent'].includes(String(priority))) {
      return res.status(422).json({ ok: false, code: 'FULFILLMENT_PRIORITY_INVALID' });
    }
    if (assigned_to_name !== undefined && (typeof assigned_to_name !== 'string' || assigned_to_name.length > 120)) {
      return res.status(422).json({ ok: false, code: 'FULFILLMENT_ASSIGNEE_INVALID' });
    }
    if (started_at !== undefined && !Number.isFinite(new Date(String(started_at)).getTime())) {
      return res.status(422).json({ ok: false, code: 'FULFILLMENT_START_DATE_INVALID' });
    }
    if (completed_at !== undefined && !Number.isFinite(new Date(String(completed_at)).getTime())) {
      return res.status(422).json({ ok: false, code: 'FULFILLMENT_COMPLETION_DATE_INVALID' });
    }
    let updated: any;
    crmRepo.update((d) => {
      const t = d.orderFulfillmentTasks.find(tsk => tsk.id === req.params.id)!;
      if (status) t.status = status;
      if (assigned_to_name) t.assigned_to_name = assigned_to_name;
      if (priority) t.priority = priority;
      if (started_at || status === 'picking') t.started_at = started_at || t.started_at || nowIso();
      if (completed_at || status === 'completed') t.completed_at = completed_at || nowIso();
      t.updated_at = nowIso();
      updated = t;
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== FULFILLMENT TASK ITEMS ====================
  router.get('/api/crm/fulfillment/tasks/:taskId/items', requireStaffAuth, requirePermission('shipping', 'view'), requireInventoryDatabase, (req, res) => {
    const db = crmRepo.read();
    const visibleOrderIds = visibleWarehouseOrderIds(req);
    const task = db.orderFulfillmentTasks.find(item => item.id === req.params.taskId && visibleOrderIds.has(String(item.order_id)));
    if (!task) return res.status(404).json({ ok: false, code: 'FULFILLMENT_TASK_NOT_FOUND' });
    const items = db.fulfillmentTaskItems.filter(i => i.task_id === req.params.taskId);
    res.json({ ok: true, data: items });
  });

  router.patch('/api/crm/fulfillment/tasks/:taskId/items/:itemId', requireStaffAuth, requirePermission('shipping', 'edit'), requireInventoryDatabase, (req, res) => {
    const { taskId, itemId } = req.params;
    const { quantity_picked, quantity_checked, quantity_shipped, supply_status, quality_status, note } = req.body || {};
    const db = crmRepo.read();
    const visibleOrderIds = visibleWarehouseOrderIds(req);
    const task = db.orderFulfillmentTasks.find(item => item.id === taskId && visibleOrderIds.has(String(item.order_id)));
    if (!task) return res.status(404).json({ ok: false, code: 'FULFILLMENT_TASK_NOT_FOUND' });
    const target = db.fulfillmentTaskItems.find(i => i.id === itemId && i.task_id === taskId);
    if (!target) return res.status(404).json({ ok: false, error: 'قلم کار یافت نشد.' });
    const quantityUnits = (value: unknown): bigint | null => {
      const text = String(value ?? '');
      if (!/^\d{1,12}(\.\d{1,3})?$/.test(text)) return null;
      const [whole, fraction = ''] = text.split('.');
      return BigInt(whole) * 1000n + BigInt((fraction + '000').slice(0, 3));
    };
    const requestedUnits = quantityUnits(target.quantity_requested);
    const pickedUnits = quantityUnits(quantity_picked === undefined ? target.quantity_picked : quantity_picked);
    const checkedUnits = quantityUnits(quantity_checked === undefined ? target.quantity_checked : quantity_checked);
    const shippedUnits = quantityUnits(quantity_shipped === undefined ? target.quantity_shipped : quantity_shipped);
    const nextSupplyStatusValue = String(supply_status === undefined ? target.supply_status : supply_status);
    const nextQualityStatusValue = String(quality_status === undefined ? target.quality_status : quality_status);
    const allowedSupplyStatuses = new Set(['needs_check','available','reserved','shortage','needs_procurement','procuring','ready_for_delivery','out_of_stock']);
    const allowedQualityStatuses = new Set(['pending','passed','failed','rework']);
    if (requestedUnits === null || pickedUnits === null || checkedUnits === null || shippedUnits === null) {
      return res.status(422).json({ ok: false, code: 'FULFILLMENT_QUANTITY_INVALID', error: 'مقادیر جمع‌آوری، کنترل و ارسال باید عدد مثبت یا صفر با حداکثر سه رقم اعشار باشند.' });
    }
    if (pickedUnits > requestedUnits || checkedUnits > pickedUnits || shippedUnits > checkedUnits) {
      return res.status(409).json({ ok: false, code: 'FULFILLMENT_QUANTITY_SEQUENCE_INVALID', error: 'ترتیب مقادیر باید ارسال‌شده ≤ کنترل‌شده ≤ جمع‌آوری‌شده ≤ مقدار سفارش باشد.' });
    }
    if (!allowedSupplyStatuses.has(nextSupplyStatusValue) || !allowedQualityStatuses.has(nextQualityStatusValue)) {
      return res.status(422).json({ ok: false, code: 'FULFILLMENT_ITEM_STATUS_INVALID' });
    }
    const nextSupplyStatus = nextSupplyStatusValue as typeof target.supply_status;
    const nextQualityStatus = nextQualityStatusValue as typeof target.quality_status;
    if (shippedUnits > 0n && nextQualityStatus !== 'passed') {
      return res.status(409).json({ ok: false, code: 'FULFILLMENT_QUALITY_REQUIRED', error: 'ارسال کالا فقط پس از تأیید کنترل کیفیت مجاز است.' });
    }
    if (note !== undefined && (typeof note !== 'string' || note.length > 1000)) {
      return res.status(422).json({ ok: false, code: 'FULFILLMENT_NOTE_INVALID' });
    }
    let updated: any;
    crmRepo.update((d) => {
      const it = d.fulfillmentTaskItems.find(i => i.id === itemId && i.task_id === taskId)!;
      if (quantity_picked !== undefined) it.quantity_picked = Number(quantity_picked);
      if (quantity_checked !== undefined) it.quantity_checked = Number(quantity_checked);
      if (quantity_shipped !== undefined) it.quantity_shipped = Number(quantity_shipped);
      it.supply_status = nextSupplyStatus;
      it.quality_status = nextQualityStatus;
      if (note !== undefined) it.note = note;
      it.updated_at = nowIso();
      updated = it;
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== PRODUCT CREATION REQUESTS ====================
  router.get('/api/crm/products/requests', requireStaffAuth, requirePermission('settings', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({ ok: true, data: db.productCreationRequests.sort((a: ProductCreationRequestRecord, b: ProductCreationRequestRecord) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime()) });
  });

  router.post('/api/crm/products/requests', requireStaffAuth, requirePermission('settings', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const { request_code, proposed_name, brand, specifications, unit, category, supplier_name, image_url, reason } = req.body || {};
    if (!request_code || !proposed_name || !reason) {
      return res.status(400).json({ ok: false, error: 'کد درخواست، نام پیشنهادی و دلیل الزامی است.' });
    }
    const db = crmRepo.read();
    if (db.productCreationRequests.some(r => r.request_code === request_code)) {
      return res.status(409).json({ ok: false, error: 'کد درخواست قبلاً ثبت شده است.' });
    }
    const existing = db.productCreationRequests.find(r => r.proposed_name === proposed_name);
    if (existing) {
      return res.status(409).json({ ok: false, error: 'یک درخواست با این نام قبلاً ثبت شده است.' });
    }
    const id = `prodreq-${crypto.randomUUID()}`;
    const now = nowIso();
    const record: ProductCreationRequestRecord = {
      id,
      request_code,
      proposed_name,
      brand,
      specifications,
      unit: unit || 'عدد',
      category,
      supplier_name,
      image_url,
      reason,
      requested_by_user_id: ctx.user.id,
      requested_by_name: ctx.user.fullName,
      requested_at: now,
      status: 'pending_identification',
    };
    crmRepo.update((d) => { d.productCreationRequests.push(record); });
    res.status(201).json({ ok: true, data: record });
  });

  router.patch('/api/crm/products/requests/:id', requireStaffAuth, requirePermission('settings', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.productCreationRequests.find(r => r.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'درخواست تعریف کالا یافت نشد.' });
    const { status, reviewed_by_name, rejection_reason, sepidar_product_id, note } = req.body || {};
    const validTransitions: Record<string, string[]> = {
      pending_identification: ['under_review', 'rejected'],
      under_review: ['approved', 'rejected', 'pending_identification'],
      approved: ['created_in_sepidar', 'rejected'],
      rejected: ['under_review'],
      created_in_sepidar: [],
    };
    if (status && status !== target.status && !(validTransitions[target.status] || []).includes(status)) {
      return res.status(409).json({ ok: false, error: `تغییر وضعیت از «${target.status}» به «${status}» مجاز نیست.` });
    }
    let updated: any;
    crmRepo.update((d) => {
      const r = d.productCreationRequests.find((pr) => pr.id === req.params.id)!;
      const prevStatus = r.status;
      if (status) r.status = status;
      if (reviewed_by_name) r.reviewed_by_name = reviewed_by_name;
      if (rejection_reason) r.rejection_reason = rejection_reason;
      if (sepidar_product_id) r.sepidar_product_id = sepidar_product_id;
      if (note) r.note = note;
      const now = nowIso();
      if (status === 'approved' || status === 'rejected') {
        r.reviewed_at = now;
      }
      if (status === 'created_in_sepidar') {
        r.sepidar_synced_at = now;
      }
      d.productApprovalHistory.push({
        id: Date.now() + Math.random(),
        request_id: r.id,
        from_status: prevStatus,
        to_status: status || prevStatus,
        actor_user_id: ctx.user.id,
        actor_name: ctx.user.fullName,
        reason: rejection_reason || note,
        created_at: now,
      } as any);
      updated = r;
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== INVENTORY DISCREPANCIES ====================
  router.get('/api/crm/inventory/discrepancies', requireStaffAuth, requirePermission('supply', 'view'), requireInventoryDatabase, (_req,res)=>{transaction(client=>listDiscrepancies(client)).then(data=>res.json({ok:true,data})).catch(()=>res.status(503).json({ok:false,code:'DISCREPANCY_READ_FAILED'}));});

  router.post('/api/crm/inventory/discrepancies', requireStaffAuth, requirePermission('supply', 'create'), requireInventoryDatabase, (req,res)=>{const ctx=req.staffAuth!,body=req.body||{};if(!body.discrepancy_code||!body.sku||body.physical_qty===undefined||!body.reason_category||!body.reason_details)return res.status(400).json({ok:false,code:'DISCREPANCY_FIELDS_REQUIRED'});const id='disc-'+crypto.randomUUID();transaction(client=>createDiscrepancy(client,{id,discrepancyCode:String(body.discrepancy_code),sku:String(body.sku),locationId:body.location_id,physicalQty:body.physical_qty,systemQty:body.system_qty,reasonCategory:String(body.reason_category),reasonDetails:String(body.reason_details),reporterUserId:ctx.user.id,reporterName:ctx.user.fullName})).then(data=>{auditWarehouseAction(ctx,'inventory_discrepancy_created',String(data.id),'ثبت مغایرت موجودی '+String(data.discrepancy_code||data.id));res.status(201).json({ok:true,data});}).catch((error:any)=>error instanceof WarehouseError?res.status(error.status).json({ok:false,code:error.code,error:error.message}):res.status(503).json({ok:false,code:'DISCREPANCY_PERSIST_FAILED'}));});
  router.patch('/api/crm/inventory/discrepancies/:id',requireStaffAuth,requirePermission('supply','approve'),requireInventoryDatabase,(req,res)=>{
    const ctx=req.staffAuth!,body=req.body||{};
    if(!['investigate','approve','reject'].includes(String(body.action)))return res.status(422).json({ok:false,code:'DISCREPANCY_ACTION_INVALID',error:'اقدام رسیدگی به مغایرت معتبر نیست.'});
    transaction(client=>resolveDiscrepancy(client,{id:String(req.params.id),action:body.action,reason:String(body.reason||''),actorUserId:ctx.user.id,actorName:ctx.user.fullName}))
      .then(data=>{auditWarehouseAction(ctx,data.status==='resolved'?'inventory_discrepancy_resolved':data.status==='rejected'?'inventory_discrepancy_rejected':'inventory_discrepancy_investigating',String(data.id),'رسیدگی مغایرت '+String(data.discrepancy_code||data.id)+' · '+String(data.status));res.json({ok:true,data});})
      .catch((error:any)=>error instanceof WarehouseError?res.status(error.status).json({ok:false,code:error.code,error:error.message}):res.status(503).json({ok:false,code:'DISCREPANCY_RESOLUTION_FAILED'}));
  });


  router.get('/api/crm/inventory/sepidar-products',requireStaffAuth,requirePermission('supply','view'),requireInventoryDatabase,(req,res)=>{const q=String(req.query.q||'').trim().slice(0,100);transaction(client=>listCurrentSepidarProducts(client,q)).then(data=>res.json({ok:true,data})).catch((error:any)=>res.status(error instanceof WarehouseError?error.status:503).json({ok:false,code:error?.code||'SEPIDAR_PRODUCT_CATALOG_UNAVAILABLE'}));});
  router.get('/api/crm/inventory/quarantine',requireStaffAuth,requirePermission('supply','view'),requireInventoryDatabase,(_req,res)=>{transaction(client=>listQuarantineHolds(client)).then(data=>res.json({ok:true,data})).catch(()=>res.status(503).json({ok:false,code:'QUARANTINE_READ_FAILED'}));});
  router.post('/api/crm/inventory/quarantine',requireStaffAuth,requirePermission('supply','create'),requireInventoryDatabase,(req,res)=>{const ctx=req.staffAuth!,body=req.body||{};transaction(client=>createQuarantineHold(client,{sku:String(body.sku||''),quantity:body.quantity,locationId:body.location_id,reason:String(body.reason||''),referenceId:body.reference_id||crypto.randomUUID(),kind:body.kind==='supplier_return'?'supplier_return':'manual',supplierName:body.supplier_name,supplierReference:body.supplier_reference,actorUserId:ctx.user.id,actorName:ctx.user.fullName})).then(data=>{auditWarehouseAction(ctx,body.kind==='supplier_return'?'supplier_return_opened':'inventory_quarantined',String(data.id),'ثبت پرونده قرنطینه '+String(data.sku)+' · '+String(body.kind||'manual'));res.status(201).json({ok:true,data});}).catch((error:any)=>error instanceof WarehouseError?res.status(error.status).json({ok:false,code:error.code,error:error.message}):res.status(503).json({ok:false,code:'QUARANTINE_CREATE_FAILED'}));});
  router.patch('/api/crm/inventory/quarantine/:id',requireStaffAuth,requirePermission('supply','edit'),requireInventoryDatabase,(req,res)=>{const ctx=req.staffAuth!,body=req.body||{};if(!['release','return'].includes(String(body.action)))return res.status(422).json({ok:false,code:'QUARANTINE_ACTION_INVALID'});transaction(client=>resolveQuarantineHold(client,{id:String(req.params.id),action:body.action,reason:String(body.reason||''),actorUserId:ctx.user.id,actorName:ctx.user.fullName})).then(data=>{auditWarehouseAction(ctx,body.action==='return'?'supplier_return_completed':'quarantine_released',String(req.params.id),'تعیین تکلیف قرنطینه '+String(req.params.id)+' · '+String(body.action));res.json({ok:true,data});}).catch((error:any)=>error instanceof WarehouseError?res.status(error.status).json({ok:false,code:error.code,error:error.message}):res.status(503).json({ok:false,code:'QUARANTINE_RESOLVE_FAILED'}));});

  // ==================== WAREHOUSE EXIT CHECKS ====================
  router.get('/api/crm/warehouse/exit-checks', requireStaffAuth, requirePermission('shipping', 'view'), requireInventoryDatabase, (req, res) => {
    if (!databaseEnabled()) return res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED' });
    const visibleOrderIds = visibleWarehouseOrderIds(req);
    if (!visibleOrderIds.size) return res.json({ ok: true, data: [] });
    transaction(async (client) => {
      const result = await client.query(
        `SELECT id, check_code, order_id, shipment_id, checked_by_user_id, checked_by_name,
                checked_at, status, items_checked, items_passed, items_failed, failure_reason, note
           FROM crm.warehouse_exit_checks
          WHERE source_binding = $1
          ORDER BY checked_at DESC
          LIMIT 1000`,
        [CRM_NATIVE_INVENTORY_BINDING]
      );
      return result.rows.filter(row => visibleOrderIds.has(String(row.order_id)));
    }).then(data => res.json({ ok: true, data }))
      .catch(() => res.status(500).json({ ok: false, code: 'EXIT_CHECK_READ_FAILED' }));
  });


  router.get('/api/crm/warehouse/exit-checks/shipments/:shipmentId/lines',requireStaffAuth,requirePermission('shipping','view'),requireInventoryDatabase,(req,res)=>{
    const orderId=String(req.query.order_id||''),shipmentId=String(req.params.shipmentId||'');
    const visible=visibleWarehouseOrderIds(req);
    if(!orderId||!visible.has(orderId))return res.status(404).json({ok:false,code:'EXIT_ORDER_SHIPMENT_INVALID'});
    transaction(client=>readShipmentExitLines(client,shipmentId,orderId)).then(data=>res.json({ok:true,data}))
      .catch((error:any)=>res.status(error instanceof WarehouseError?error.status:503).json({ok:false,code:error?.code||'EXIT_LINES_READ_FAILED',error:error?.message}));
  });

  router.post('/api/crm/warehouse/exit-checks', requireStaffAuth, requirePermission('shipping', 'create'), requireInventoryDatabase, (req, res) => {
    if (!databaseEnabled()) {
      return res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED', error: 'ثبت کنترل خروج انبار فقط با اتصال فعال PostgreSQL مجاز است.' });
    }
    const ctx = req.staffAuth!;
    const { check_code, order_id, shipment_id, line_checks, failure_reason, note } = req.body || {};
    if (!check_code || !order_id || !shipment_id) {
      return res.status(400).json({ ok: false, error: 'کد بررسی، سفارش و مرسوله الزامی است.' });
    }
    const db=crmRepo.read();
    const visibleOrderIds=visibleWarehouseOrderIds(req);
    const order=db.orders.find(o=>o.id===order_id&&visibleOrderIds.has(String(o.id)));
    const shipment=db.shipments.find(x=>x.id===shipment_id&&x.orderId===order_id);
    if(!order||!shipment)return res.status(404).json({ok:false,code:'EXIT_ORDER_SHIPMENT_INVALID',error:'مرسوله باید متعلق به همین سفارش باشد.'});
    if(!Array.isArray(line_checks)||line_checks.length===0)
      return res.status(422).json({ok:false,code:'EXIT_LINE_CHECKS_REQUIRED',error:'ابتدا اقلام مرسوله را بارگذاری و تک‌تک کنترل کنید.'});
    const checked=line_checks.length;
    const passed=line_checks.filter((x:any)=>x?.result==='passed').length;
    const failed=line_checks.filter((x:any)=>x?.result==='failed').length;
    if(passed+failed!==checked||line_checks.some((x:any)=>!['passed','failed'].includes(x?.result))||
       line_checks.some((x:any)=>x?.result==='failed'&&!String(x?.failure_reason||'').trim()))
      return res.status(422).json({ok:false,code:'EXIT_CHECK_COUNTS_INVALID',error:'نتیجه و علت مغایرت هر قلم باید جداگانه مشخص شود.'});
    const id = `exit-${crypto.randomUUID()}`;
    transaction(client=>createPendingExitCheck(client,{
      id,checkCode:String(check_code),orderId:String(order_id),shipmentId:String(shipment_id),
      checkedLines:checked,passedLines:passed,failedLines:failed,lineChecks:line_checks,failureReason:failure_reason||line_checks.filter((x:any)=>x.result==='failed').map((x:any)=>x.failure_reason).join('؛'),
      note,checkerUserId:ctx.user.id,checkerName:ctx.user.fullName
    })).then(data=>res.status(201).json({ok:true,data})).catch((error:any)=>{
      if(error instanceof WarehouseError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      return res.status(500).json({ok:false,code:'EXIT_CHECK_PERSIST_FAILED',error:'ثبت کنترل خروج در پایگاه داده انجام نشد.'});
    });
  });

  // A created exit check is pending until an authorized warehouse reviewer
  // records the final result. Shipment departure reads this persisted verdict.
  router.patch('/api/crm/warehouse/exit-checks/:id', requireStaffAuth, requirePermission('shipping', 'edit'), requireInventoryDatabase, (req, res) => {
    const { status, failure_reason, note } = req.body || {};
    if (!['passed', 'failed', 'rework'].includes(String(status))) {
      return res.status(400).json({ ok: false, code: 'INVALID_EXIT_CHECK_STATUS', error: 'نتیجه کنترل باید موفق، ناموفق یا نیازمند اصلاح باشد.' });
    }
    if (!databaseEnabled()) return res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED' });
    transaction(async (client) => {
      const current = await client.query(
        `SELECT id, check_code, order_id, shipment_id, checked_by_user_id, checked_by_name,
                checked_at, status, items_checked, items_passed, items_failed, failure_reason, note
           FROM crm.warehouse_exit_checks
          WHERE id = $1 AND source_binding = $2
          FOR UPDATE`,
        [req.params.id, CRM_NATIVE_INVENTORY_BINDING]
      );
      const existing = current.rows[0];
      if (!existing) throw Object.assign(new Error('EXIT_CHECK_NOT_FOUND'), { code: 'EXIT_CHECK_NOT_FOUND' });
      const db=crmRepo.read();
      const visibleOrderIds=visibleWarehouseOrderIds(req);
      const order=db.orders.find(o=>o.id===existing.order_id&&visibleOrderIds.has(String(o.id)));
      if(!order||!db.shipments.some(x=>x.id===existing.shipment_id&&x.orderId===existing.order_id))throw Object.assign(new Error('EXIT_CHECK_NOT_FOUND'),{code:'EXIT_CHECK_NOT_FOUND'});
      if (existing.status !== 'pending') throw Object.assign(new Error('EXIT_CHECK_ALREADY_REVIEWED'), { code: 'EXIT_CHECK_ALREADY_REVIEWED' });
      if (status === 'passed' && (Number(existing.items_checked || 0) <= 0 || Number(existing.items_failed || 0) !== 0 || Number(existing.items_passed || 0) !== Number(existing.items_checked || 0))) {
        throw Object.assign(new Error('EXIT_CHECK_ITEMS_NOT_PASSED'), { code: 'EXIT_CHECK_ITEMS_NOT_PASSED' });
      }
      const updated = await client.query(
        `UPDATE crm.warehouse_exit_checks
            SET status = $3,
                failure_reason = COALESCE($4, failure_reason),
                note = COALESCE($5, note),
                checked_at = now()
          WHERE id = $1 AND source_binding = $2
          RETURNING id, check_code, order_id, shipment_id, checked_by_user_id, checked_by_name,
                    checked_at, status, items_checked, items_passed, items_failed, failure_reason, note`,
        [req.params.id, CRM_NATIVE_INVENTORY_BINDING, status,
          failure_reason === undefined ? null : String(failure_reason),
          note === undefined ? null : String(note)]
      );
      return updated.rows[0];
    }).then(row => res.json({ ok: true, data: row }))
      .catch((error: any) => {
        if (error?.code === 'EXIT_CHECK_NOT_FOUND') return res.status(404).json({ ok: false, code: error.code, error: 'کنترل خروج انبار یافت نشد.' });
        if (['EXIT_CHECK_ALREADY_REVIEWED','EXIT_CHECK_ITEMS_NOT_PASSED'].includes(error?.code)) return res.status(409).json({ ok: false, code: error.code, error: 'کنترل خروج قابل تأیید نیست یا قبلاً بررسی شده است.' });
        return res.status(500).json({ ok: false, code: 'EXIT_CHECK_PERSIST_FAILED', error: 'ذخیره نتیجه کنترل خروج در پایگاه داده انجام نشد.' });
      });
  });

  // Physical dispatch is deliberately separate from exit authorization.
  // A passed check alone never releases reservations or changes physical stock.
  router.post('/api/crm/warehouse/shipments/:id/dispatch',requireStaffAuth,requirePermission('shipping','edit'),requireInventoryDatabase,(req,res)=>{
    const ctx=req.staffAuth!;
    const shipmentId=String(req.params.id||'');
    const visible=visibleWarehouseOrderIds(req);
    transaction(async client=>{
      const owner=await client.query('SELECT order_id FROM crm.shipments WHERE id=$1',[shipmentId]);
      if(!owner.rows[0]||!visible.has(String(owner.rows[0].order_id)))throw new WarehouseError('SHIPMENT_NOT_FOUND','مرسوله پیدا نشد.',404);
      return dispatchShipment(client,{shipmentId,actorUserId:ctx.user.id,actorName:ctx.user.fullName});
    }).then(data=>{
      if(!data.deduplicated)auditWarehouseAction(ctx,'shipment.physical_dispatch',shipmentId,'ثبت خروج فیزیکی در دفتر موجودی');
      return res.json({ok:true,data});
    }).catch((error:any)=>{
      if(error instanceof WarehouseError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      return res.status(500).json({ok:false,code:'SHIPMENT_DISPATCH_FAILED',error:'ثبت خروج فیزیکی مرسوله انجام نشد.'});
    });
  });


  // Proof-backed delivery is distinct from the physical dispatch endpoint above.
  router.post('/api/crm/warehouse/shipments/:id/deliveries',requireStaffAuth,requirePermission('shipping','edit'),requireInventoryDatabase,async(req,res)=>{
    const ctx=req.staffAuth!,body=req.body||{},shipmentId=String(req.params.id||'');
    const visible=visibleWarehouseOrderIds(req);
    try{
      const data=await transaction(async client=>{
        const owner=await client.query(`SELECT order_id,contact_id FROM crm.shipments WHERE id=$1`,[shipmentId]);
        if(!owner.rows[0]||!visible.has(String(owner.rows[0].order_id)))throw new WarehouseError('SHIPMENT_NOT_FOUND','مرسوله پیدا نشد.',404);
        const db=crmRepo.read(),order=db.orders.find(o=>o.id===String(owner.rows[0].order_id)&&o.contactId===String(owner.rows[0].contact_id));
        if(!order||!hasFinancialClearance(order,orderFinancialEvidence(order,db.payments,db.creditReservations,db.cheques)))
          throw new WarehouseError('FULFILLMENT_FINANCE_REQUIRED','ثبت تحویل فقط پس از تأیید مالی همان سفارش مجاز است.',409);
        const result=await recordShipmentDelivery(client,{shipmentId,deliveryId:String(body.delivery_id||''),proofReference:String(body.proof_reference||''),
          deliveredAt:String(body.delivered_at||''),items:Array.isArray(body.items)?body.items:[],actorUserId:ctx.user.id,actorName:ctx.user.fullName});
        if(result.orderFullyDelivered){
          const orderForTransition={...order,shippingStatus:'delivered',actualDeliveryDate:String(body.delivered_at).slice(0,10)};
          const evidence=orderFinancialEvidence(orderForTransition,db.payments,db.creditReservations,db.cheques);
          assertOrderStatusTransition({order:orderForTransition,proforma:orderForTransition.proformaId?db.proformas.find(item=>item.id===orderForTransition.proformaId):undefined,hasActiveShipments:false,evidence},'completed');
          await client.query(`UPDATE crm.orders SET status='completed',shipping_status='delivered',updated_at=now()::text WHERE id=$1 AND status NOT IN ('cancelled','completed')`,[order.id]);
        }
        return result;
      });
      if(data.outboxEventId){try{await notifyRealtimeEvent(data.outboxEventId);}catch{/* durable outbox remains pending for listener recovery */}}
      return res.json({ok:true,data});
    }catch(error:any){
      if(error instanceof WarehouseError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      if(error instanceof OrderWorkflowError)return res.status(error.httpStatus).json({ok:false,code:error.code,error:error.message});
      console.error('[CRM shipment delivery]',error instanceof Error?error.message.slice(0,240):'unknown failure');
      return res.status(503).json({ok:false,code:'SHIPMENT_DELIVERY_FAILED',error:'ثبت مدرک تحویل در دفتر انبار انجام نشد.'});
    }
  });

  return router;
}
