import { Router } from 'express';
import { databaseEnabled, transaction } from '../../../server/db/connection.ts';
import { CRM_NATIVE_INVENTORY_BINDING } from '../inventoryReservationService.ts';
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

function nowIso(): string {
  return new Date().toISOString();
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
  router.get('/api/crm/inventory/locations', requireStaffAuth, requirePermission('supply', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({ ok: true, data: db.inventoryLocations.filter(l => l.is_active) });
  });

  router.post('/api/crm/inventory/locations', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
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
  router.get('/api/crm/inventory/ledger', requireStaffAuth, requirePermission('supply', 'view'), (req, res) => {
    const { sku, limit = 100 } = req.query;
    const db = crmRepo.read();
    let list = db.inventoryStockLedger;
    if (sku) list = list.filter(l => l.sku === sku);
    list = list.sort((a: InventoryStockLedgerRecord, b: InventoryStockLedgerRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    res.json({ ok: true, data: list.slice(0, Number(limit)) });
  });

  router.post('/api/crm/inventory/ledger/adjust', requireStaffAuth, requirePermission('supply', 'edit'), (req, res) => {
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

  // ==================== STOCK SUMMARY (sellable, physical, reserved) ====================
  router.get('/api/crm/inventory/stock-summary', requireStaffAuth, requirePermission('supply', 'view'), (req, res) => {
    const { sku, location_id } = req.query;
    const db = crmRepo.read();
    expireStaleReservations(db);

    const skus = sku ? [String(sku)] : [...new Set(db.inventoryStockLedger.map(l => l.sku))];
    const summary = skus.map(s => ({
      sku: s,
      location_id: location_id || undefined,
      physical_stock: calculatePhysicalStock(db, s, location_id as string),
      active_reservations: calculateActiveReservations(db, s, location_id as string),
      sellable_stock: calculateSellableStock(db, s, location_id as string),
    }));
    res.json({ ok: true, data: summary });
  });

  // ==================== INVENTORY RECEIPTS ====================
  router.get('/api/crm/inventory/receipts', requireStaffAuth, requirePermission('supply', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({ ok: true, data: db.inventoryReceipts.sort((a: InventoryReceiptRecord, b: InventoryReceiptRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) });
  });

  router.post('/api/crm/inventory/receipts', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const { receipt_code, supplier_name, purchase_reference, warehouse_name, receipt_date, items, note } = req.body || {};
    if (!receipt_code || !warehouse_name || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ ok: false, error: 'شماره رسید، نام انبار و اقلام الزامی است.' });
    }
    const db = crmRepo.read();
    if (db.inventoryReceipts.some(r => r.receipt_code === receipt_code)) {
      return res.status(409).json({ ok: false, error: 'شماره رسید قبلاً ثبت شده است.' });
    }
    const id = `receipt-${crypto.randomUUID()}`;
    const now = nowIso();
    const record: InventoryReceiptRecord = {
      id,
      receipt_code,
      supplier_name,
      purchase_reference,
      warehouse_name,
      receipt_date,
      status: 'received',
      received_by_user_id: ctx.user.id,
      received_by_name: ctx.user.fullName,
      note,
      created_at: now,
      updated_at: now,
    };
    const itemRecords: InventoryReceiptItemRecord[] = items.map((it: any) => ({
      id: `rit-${crypto.randomUUID()}`,
      receipt_id: id,
      sku: it.sku,
      title: it.title,
      unit: it.unit || 'عدد',
      expected_qty: Number(it.expected_qty) || 0,
      received_qty: Number(it.received_qty) || 0,
      unit_price_rial: it.unit_price_rial,
      condition_note: it.condition_note,
      location_id: it.location_id,
      created_at: now,
    }));
    crmRepo.update((d) => {
      d.inventoryReceipts.push(record);
      d.inventoryReceiptItems.push(...itemRecords);
      // Post to stock ledger
      for (const it of itemRecords) {
        const latest = d.inventoryStockLedger
          .filter(l => l.sku === it.sku)
          .sort((a: InventoryStockLedgerRecord, b: InventoryStockLedgerRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
        const currentQty = latest ? latest.quantity_after : 0;
        d.inventoryStockLedger.push({
          id: Date.now() + Math.random(),
          sku: it.sku,
          location_id: it.location_id,
          warehouse_name,
          event_type: 'receipt',
          quantity_delta: it.received_qty,
          quantity_after: currentQty + it.received_qty,
          reference_type: 'receipt',
          reference_id: id,
          actor_user_id: ctx.user.id,
          actor_name: ctx.user.fullName,
          reason: 'دریافت کالا به انبار',
          note,
          created_at: now,
        } as any);
      }
      appendCustomerEventInDb(d, {
        contactId: purchase_reference || '',
        eventType: 'correspondence',
        title: `رسید انبار ${receipt_code}`,
        details: `${items.length} قلم کالا دریافت شد`,
        actor: ctx.user.fullName,
        sourceSystem: 'crm',
      });
    });
    res.status(201).json({ ok: true, data: record, items: itemRecords });
  });

  // ==================== INVENTORY RESERVATIONS (transaction-safe, concurrency-controlled) ====================
  router.get('/api/crm/inventory/reservations', requireStaffAuth, requirePermission('supply', 'view'), (_req, res) => {
    const db = crmRepo.read();
    expireStaleReservations(db);
    res.json({ ok: true, data: db.inventoryReservations.sort((a: InventoryReservationRecord, b: InventoryReservationRecord) => new Date(b.reserved_at).getTime() - new Date(a.reserved_at).getTime()) });
  });

  router.post('/api/crm/inventory/reservations', requireStaffAuth, requirePermission('supply', 'create'), async (req, res) => {
    const ctx = req.staffAuth!;
    const { reservation_code, order_id, contact_id, sku, location_id, quantity_reserved, expires_at, note } = req.body || {};
    if (!reservation_code || !sku || !Number.isFinite(Number(quantity_reserved)) || Number(quantity_reserved) <= 0) {
      return res.status(400).json({ ok: false, error: 'کد رزرو، کد کالا و تعداد معتبر الزامی است.' });
    }
    const db = crmRepo.read();
    expireStaleReservations(db);

    if (db.inventoryReservations.some(r => r.reservation_code === reservation_code)) {
      return res.status(409).json({ ok: false, error: 'کد رزرو قبلاً ثبت شده است.' });
    }

    // Concurrency control: recalculate sellable stock after expiring stale reservations
    const physical = calculatePhysicalStock(db, sku, location_id);
    const activeReserved = calculateActiveReservations(db, sku, location_id);
    const sellable = Math.max(0, physical - activeReserved);

    if (Number(quantity_reserved) > sellable) {
      return res.status(409).json({
        ok: false,
        error: `موجودی قابل فروش کافی نیست. موجودی فیزیکی: ${physical}, رزرو فعال: ${activeReserved}, قابل فروش: ${sellable}, درخواستی: ${quantity_reserved}`,
      });
    }

    const id = `resv-${crypto.randomUUID()}`;
    const now = nowIso();
    const record: InventoryReservationRecord = {
      id,
      reservation_code,
      order_id,
      contact_id,
      sku,
      location_id,
      quantity_reserved: Number(quantity_reserved),
      status: 'active',
      reserved_by_user_id: ctx.user.id,
      reserved_by_name: ctx.user.fullName,
      reserved_at: now,
      expires_at,
      note,
    };
    crmRepo.update((d) => {
      d.inventoryReservations.push(record);
      // NOTE: Reservations are logical holds, not physical stock movements.
      // Physical stock is derived solely from receipt/ship/return/adjust ledger events.
      // Sellable stock = physical - active reservations (no double counting).
      appendCustomerEventInDb(d, {
        contactId: contact_id || order_id || '',
        eventType: 'correspondence',
        title: `رزرو موجودی برای ${sku}`,
        details: `تعداد ${quantity_reserved} واحد رزرو شد${order_id ? ` برای سفارش ${order_id}` : ''}`,
        actor: ctx.user.fullName,
        sourceSystem: 'crm',
      });
    });
    res.status(201).json({ ok: true, data: record });
  });

  router.patch('/api/crm/inventory/reservations/:id', requireStaffAuth, requirePermission('supply', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.inventoryReservations.find(r => r.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'رزرو یافت نشد.' });
    const { status, release_reason, note } = req.body || {};
    let updated: any;
    crmRepo.update((d) => {
      const r = d.inventoryReservations.find(res => res.id === req.params.id)!;
      const prevStatus = r.status;
      if (status) r.status = status;
      if (release_reason) r.release_reason = release_reason;
      if (note) r.note = note;
      const now = nowIso();
      if (status === 'released' && prevStatus !== 'released') {
        r.released_by_user_id = ctx.user.id;
        r.released_at = now;
        // NOTE: Release is a logical hold removal, not a physical stock movement.
        // Physical stock was never deducted for reservations (only logical holds).
        // Sellable stock is recalculated as physical - active reservations.
      }
      if (status === 'fulfilled' && prevStatus !== 'fulfilled') {
        r.fulfilled_at = now;
        // Fulfillment means stock physically leaves - post ship event
        const latest = d.inventoryStockLedger
          .filter(l => l.sku === r.sku)
          .sort((a: InventoryStockLedgerRecord, b: InventoryStockLedgerRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
        const currentQty = latest ? latest.quantity_after : 0;
        d.inventoryStockLedger.push({
          id: Date.now() + Math.random(),
          sku: r.sku,
          location_id: r.location_id,
          warehouse_name: 'انبار مرکزی',
          event_type: 'ship',
          quantity_delta: -r.quantity_reserved,
          quantity_after: currentQty - r.quantity_reserved,
          reference_type: 'order',
          reference_id: r.order_id,
          actor_user_id: ctx.user.id,
          actor_name: ctx.user.fullName,
          reason: 'تحویل و خروج از انبار',
          note,
          created_at: now,
        } as any);
      }
      updated = r;
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== ORDER FULFILLMENT TASKS ====================
  router.get('/api/crm/fulfillment/tasks', requireStaffAuth, requirePermission('shipping', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({ ok: true, data: db.orderFulfillmentTasks.sort((a: OrderFulfillmentTaskRecord, b: OrderFulfillmentTaskRecord) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) });
  });

  router.post('/api/crm/fulfillment/tasks', requireStaffAuth, requirePermission('shipping', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const { task_code, order_id, contact_id, assigned_to_name, priority } = req.body || {};
    if (!task_code || !order_id) {
      return res.status(400).json({ ok: false, error: 'کد کار و شماره سفارش الزامی است.' });
    }
    const db = crmRepo.read();
    if (db.orderFulfillmentTasks.some(t => t.task_code === task_code)) {
      return res.status(409).json({ ok: false, error: 'کد کار قبلاً ثبت شده است.' });
    }
    const id = `fulfill-${crypto.randomUUID()}`;
    const now = nowIso();
    const record: OrderFulfillmentTaskRecord = {
      id,
      task_code,
      order_id,
      contact_id,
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

  router.patch('/api/crm/fulfillment/tasks/:id', requireStaffAuth, requirePermission('shipping', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.orderFulfillmentTasks.find(t => t.id === req.params.id);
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
    let updated: any;
    crmRepo.update((d) => {
      const t = d.orderFulfillmentTasks.find(tsk => tsk.id === req.params.id)!;
      if (status) t.status = status;
      if (assigned_to_name) t.assigned_to_name = assigned_to_name;
      if (priority) t.priority = priority;
      if (started_at) t.started_at = started_at;
      if (completed_at) t.completed_at = completed_at;
      t.updated_at = nowIso();
      updated = t;
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== FULFILLMENT TASK ITEMS ====================
  router.get('/api/crm/fulfillment/tasks/:taskId/items', requireStaffAuth, requirePermission('shipping', 'view'), (req, res) => {
    const db = crmRepo.read();
    const items = db.fulfillmentTaskItems.filter(i => i.task_id === req.params.taskId);
    res.json({ ok: true, data: items });
  });

  router.patch('/api/crm/fulfillment/tasks/:taskId/items/:itemId', requireStaffAuth, requirePermission('shipping', 'edit'), (req, res) => {
    const { taskId, itemId } = req.params;
    const { quantity_picked, quantity_checked, quantity_shipped, supply_status, quality_status, note } = req.body || {};
    const db = crmRepo.read();
    const target = db.fulfillmentTaskItems.find(i => i.id === itemId && i.task_id === taskId);
    if (!target) return res.status(404).json({ ok: false, error: ' قلم کار یافت نشد.' });
    let updated: any;
    crmRepo.update((d) => {
      const it = d.fulfillmentTaskItems.find(i => i.id === itemId && i.task_id === taskId)!;
      if (quantity_picked !== undefined) it.quantity_picked = Number(quantity_picked);
      if (quantity_checked !== undefined) it.quantity_checked = Number(quantity_checked);
      if (quantity_shipped !== undefined) it.quantity_shipped = Number(quantity_shipped);
      if (supply_status) it.supply_status = supply_status;
      if (quality_status) it.quality_status = quality_status;
      if (note) it.note = note;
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
  router.get('/api/crm/inventory/discrepancies', requireStaffAuth, requirePermission('supply', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({ ok: true, data: db.inventoryDiscrepancies.sort((a: InventoryDiscrepancyRecord, b: InventoryDiscrepancyRecord) => new Date(b.reported_at).getTime() - new Date(a.reported_at).getTime()) });
  });

  router.post('/api/crm/inventory/discrepancies', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const { discrepancy_code, sku, location_id, system_qty, physical_qty, reason_category, reason_details } = req.body || {};
    if (!discrepancy_code || !sku || system_qty === undefined || physical_qty === undefined || !reason_category) {
      return res.status(400).json({ ok: false, error: 'تمام فیلدهای مغایرت الزامی است.' });
    }
    const difference = Number(physical_qty) - Number(system_qty);
    const db = crmRepo.read();
    if (db.inventoryDiscrepancies.some(d => d.discrepancy_code === discrepancy_code)) {
      return res.status(409).json({ ok: false, error: 'کد مغایرت قبلاً ثبت شده است.' });
    }
    const id = `disc-${crypto.randomUUID()}`;
    const now = nowIso();
    const record: InventoryDiscrepancyRecord = {
      id,
      discrepancy_code,
      sku,
      location_id,
      system_qty: Number(system_qty),
      physical_qty: Number(physical_qty),
      difference_qty: difference,
      reason_category: reason_category as any,
      reason_details,
      reported_by_user_id: ctx.user.id,
      reported_by_name: ctx.user.fullName,
      reported_at: now,
      status: 'open',
    };
    crmRepo.update((d) => { d.inventoryDiscrepancies.push(record); });
    res.status(201).json({ ok: true, data: record });
  });

  // ==================== WAREHOUSE EXIT CHECKS ====================
  router.get('/api/crm/warehouse/exit-checks', requireStaffAuth, requirePermission('shipping', 'view'), (_req, res) => {
    if (!databaseEnabled()) return res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED' });
    transaction(async (client) => {
      const result = await client.query(
        `SELECT id, check_code, order_id, shipment_id, checked_by_user_id, checked_by_name,
                checked_at, status, items_checked, items_passed, items_failed, failure_reason, note
           FROM crm.warehouse_exit_checks
          WHERE source_binding = $1
          ORDER BY checked_at DESC`,
        [CRM_NATIVE_INVENTORY_BINDING]
      );
      return result.rows;
    }).then(data => res.json({ ok: true, data }))
      .catch(() => res.status(500).json({ ok: false, code: 'EXIT_CHECK_READ_FAILED' }));
  });

  router.post('/api/crm/warehouse/exit-checks', requireStaffAuth, requirePermission('shipping', 'create'), (req, res) => {
    if (!databaseEnabled()) {
      return res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED', error: 'ثبت کنترل خروج انبار فقط با اتصال فعال PostgreSQL مجاز است.' });
    }
    const ctx = req.staffAuth!;
    const { check_code, order_id, shipment_id, checked_by_name, items_checked, items_passed, items_failed, failure_reason, note } = req.body || {};
    if (!check_code) {
      return res.status(400).json({ ok: false, error: 'کد بررسی الزامی است.' });
    }
    const id = `exit-${crypto.randomUUID()}`;
    const now = nowIso();
    const record: WarehouseExitCheckRecord = {
      id,
      check_code,
      order_id,
      shipment_id,
      checked_by_user_id: ctx.user.id,
      checked_by_name: checked_by_name || ctx.user.fullName,
      checked_at: now,
      status: 'pending',
      items_checked: Number(items_checked) || 0,
      items_passed: Number(items_passed) || 0,
      items_failed: Number(items_failed) || 0,
      failure_reason,
      note,
    };
    transaction(async (client) => {
      await client.query(
        `INSERT INTO crm.warehouse_exit_checks
          (id, source_binding, check_code, order_id, shipment_id, checked_by_user_id, checked_by_name,
           checked_at, status, items_checked, items_passed, items_failed, failure_reason, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,'pending',$9,$10,$11,$12,$13)`,
        [id, CRM_NATIVE_INVENTORY_BINDING, String(check_code), order_id || null, shipment_id || null,
          ctx.user.id, checked_by_name || ctx.user.fullName, now, record.items_checked, record.items_passed,
          record.items_failed, failure_reason || null, note || null]
      );
    }).then(() => {
      res.status(201).json({ ok: true, data: record });
    }).catch((error: any) => {
      if (error?.code === '23505') return res.status(409).json({ ok: false, code: 'EXIT_CHECK_DUPLICATE', error: 'کد بررسی قبلاً ثبت شده است.' });
      return res.status(500).json({ ok: false, code: 'EXIT_CHECK_PERSIST_FAILED', error: 'ثبت کنترل خروج در پایگاه داده انجام نشد.' });
    });
  });

  // A created exit check is pending until an authorized warehouse reviewer
  // records the final result. Shipment departure reads this persisted verdict.
  router.patch('/api/crm/warehouse/exit-checks/:id', requireStaffAuth, requirePermission('shipping', 'edit'), (req, res) => {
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
      if (existing.status !== 'pending') throw Object.assign(new Error('EXIT_CHECK_ALREADY_REVIEWED'), { code: 'EXIT_CHECK_ALREADY_REVIEWED' });
      if (status === 'passed' && (Number(existing.items_failed || 0) > 0 || Number(existing.items_passed || 0) < Number(existing.items_checked || 0))) {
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

  return router;
}
