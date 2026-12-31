import { Router } from 'express';
import crypto from 'crypto';
import { transaction, databaseEnabled } from '../../../server/db/connection.ts';
import { requirePermission, requireStaffAuth } from '../auth.ts';
import { InventoryReservationError } from '../inventoryReservationService.ts';
import {
  adjustStock,
  createDiscrepancy,
  createExitCheck,
  createFulfillmentTask,
  createLocation,
  createProductRequest,
  createReceipt,
  listDiscrepancies,
  listExitChecks,
  listFulfillmentItems,
  listFulfillmentTasks,
  listLedger,
  listLocations,
  listProductRequests,
  listReceipts,
  updateFulfillmentItem,
  updateFulfillmentTask,
  updateProductRequest,
  WarehouseError,
} from '../warehouseService.ts';

// PostgreSQL is the only store for warehouse and fulfillment data. Every endpoint runs on a
// transaction and fails closed (503) when the database is not enabled. No JSON snapshot is read
// or written by this router.
function requireDatabase(res: any): boolean {
  if (databaseEnabled()) return true;
  res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED', error: 'سرویس انبار به پایگاه داده PostgreSQL نیاز دارد.' });
  return false;
}

function sendError(res: any, error: unknown) {
  if (error instanceof WarehouseError || error instanceof InventoryReservationError) {
    return res.status(error.status).json({ ok: false, code: error.code, error: error.message });
  }
  // Internal details are logged server-side only; the client receives a generic code.
  console.error('[warehouse] request failed', (error as Error)?.message);
  return res.status(500).json({ ok: false, code: 'WAREHOUSE_INTERNAL_ERROR', error: 'خطای داخلی سرویس انبار.' });
}

// Runs one handler inside a PostgreSQL transaction and maps its outcome to the HTTP response.
function handle(res: any, run: () => Promise<{ status?: number; body: unknown }>) {
  return run()
    .then(({ status = 200, body }) => res.status(status).json(body))
    .catch((error) => sendError(res, error));
}

function actorOf(req: any) {
  const ctx = req.staffAuth!;
  return { userId: ctx.user.id as string, name: ctx.user.fullName as string };
}

export function createInventoryFulfillmentRouter(): Router {
  const router = Router();
  const guard = (req: any, res: any) => { res.set('Cache-Control', 'no-store'); return requireDatabase(res); };

  // ==================== INVENTORY LOCATIONS ====================
  router.get('/api/crm/inventory/locations', requireStaffAuth, requirePermission('supply', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listLocations(c)) } }));
  });

  router.post('/api/crm/inventory/locations', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
    if (!guard(req, res)) return;
    const { location_code, warehouse_name, zone_name, aisle_name, shelf_name, bin_name, description } = req.body || {};
    if (!location_code || !warehouse_name) {
      return res.status(400).json({ ok: false, error: 'کد مکان و نام انبار الزامی است.' });
    }
    handle(res, async () => {
      const data = await transaction((c) => createLocation(c, {
        id: `loc-${crypto.randomUUID()}`, locationCode: location_code, warehouseName: warehouse_name,
        zoneName: zone_name, aisleName: aisle_name, shelfName: shelf_name, binName: bin_name, description,
      }));
      return { status: 201, body: { ok: true, data } };
    });
  });

  // ==================== STOCK LEDGER ====================
  router.get('/api/crm/inventory/ledger', requireStaffAuth, requirePermission('supply', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    const sku = typeof req.query.sku === 'string' && req.query.sku ? req.query.sku : null;
    const limit = Number(req.query.limit ?? 100);
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listLedger(c, sku, limit)) } }));
  });

  router.post('/api/crm/inventory/ledger/adjust', requireStaffAuth, requirePermission('supply', 'edit'), (req, res) => {
    if (!guard(req, res)) return;
    const { sku, quantity_delta, reference_type, reference_id, actor_name, reason, note, warehouse_name, location_id } = req.body || {};
    if (!sku || !Number.isFinite(Number(quantity_delta))) {
      return res.status(400).json({ ok: false, error: 'کد کالا و مقدار تغییر نامعتبر است.' });
    }
    const actor = actorOf(req);
    handle(res, async () => {
      const data = await transaction((c) => adjustStock(c, {
        sku, quantityDelta: quantity_delta, locationId: location_id ?? null, warehouseName: warehouse_name ?? null,
        reason, note: note ?? null, actorUserId: actor.userId, actorName: actor_name || actor.name,
        referenceType: reference_type ?? null, referenceId: reference_id ?? null,
      }));
      return { status: 201, body: { ok: true, data } };
    });
  });

  // ==================== INVENTORY RECEIPTS ====================
  router.get('/api/crm/inventory/receipts', requireStaffAuth, requirePermission('supply', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listReceipts(c)) } }));
  });

  router.post('/api/crm/inventory/receipts', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
    if (!guard(req, res)) return;
    const { receipt_code, supplier_name, purchase_reference, warehouse_name, receipt_date, items, note } = req.body || {};
    if (!receipt_code || !warehouse_name || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ ok: false, error: 'شماره رسید، نام انبار و اقلام الزامی است.' });
    }
    const actor = actorOf(req);
    handle(res, async () => {
      const created = await transaction((c) => createReceipt(c, {
        id: `receipt-${crypto.randomUUID()}`, receiptCode: receipt_code, supplierName: supplier_name ?? null,
        purchaseReference: purchase_reference ?? null, warehouseName: warehouse_name, receiptDate: receipt_date ?? null,
        note: note ?? null, actorUserId: actor.userId, actorName: actor.name,
        items: items.map((it: any) => ({
          itemId: `rit-${crypto.randomUUID()}`, sku: it?.sku, title: it?.title, unit: it?.unit,
          expectedQty: it?.expected_qty, receivedQty: it?.received_qty, unitPriceRial: it?.unit_price_rial ?? null,
          conditionNote: it?.condition_note ?? null, locationId: it?.location_id ?? null,
        })),
      }));
      return { status: 201, body: { ok: true, data: created.receipt, items: created.items } };
    });
  });

  // ==================== ORDER FULFILLMENT TASKS ====================
  router.get('/api/crm/fulfillment/tasks', requireStaffAuth, requirePermission('shipping', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listFulfillmentTasks(c)) } }));
  });

  router.post('/api/crm/fulfillment/tasks', requireStaffAuth, requirePermission('shipping', 'create'), (req, res) => {
    if (!guard(req, res)) return;
    const { task_code, order_id, contact_id, assigned_to_name, priority } = req.body || {};
    if (!task_code || !order_id) {
      return res.status(400).json({ ok: false, error: 'کد کار و شماره سفارش الزامی است.' });
    }
    const actor = actorOf(req);
    handle(res, async () => {
      const data = await transaction((c) => createFulfillmentTask(c, {
        id: `fulfill-${crypto.randomUUID()}`, taskCode: task_code, orderId: order_id, contactId: contact_id ?? null,
        assignedToName: assigned_to_name ?? null, priority: priority ?? null, actorUserId: actor.userId, actorName: actor.name,
      }));
      return { status: 201, body: { ok: true, data } };
    });
  });

  router.patch('/api/crm/fulfillment/tasks/:id', requireStaffAuth, requirePermission('shipping', 'edit'), (req, res) => {
    if (!guard(req, res)) return;
    const { status, assigned_to_name, priority, started_at, completed_at } = req.body || {};
    handle(res, async () => ({
      body: { ok: true, data: await transaction((c) => updateFulfillmentTask(c, req.params.id, {
        status, assignedToName: assigned_to_name, priority, startedAt: started_at, completedAt: completed_at,
      })) },
    }));
  });

  // ==================== FULFILLMENT TASK ITEMS ====================
  router.get('/api/crm/fulfillment/tasks/:taskId/items', requireStaffAuth, requirePermission('shipping', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listFulfillmentItems(c, req.params.taskId)) } }));
  });

  router.patch('/api/crm/fulfillment/tasks/:taskId/items/:itemId', requireStaffAuth, requirePermission('shipping', 'edit'), (req, res) => {
    if (!guard(req, res)) return;
    const { quantity_picked, quantity_checked, quantity_shipped, supply_status, quality_status, note } = req.body || {};
    handle(res, async () => ({
      body: { ok: true, data: await transaction((c) => updateFulfillmentItem(c, req.params.taskId, req.params.itemId, {
        quantityPicked: quantity_picked, quantityChecked: quantity_checked, quantityShipped: quantity_shipped,
        supplyStatus: supply_status, qualityStatus: quality_status, note,
      })) },
    }));
  });

  // ==================== PRODUCT CREATION REQUESTS ====================
  router.get('/api/crm/products/requests', requireStaffAuth, requirePermission('settings', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listProductRequests(c)) } }));
  });

  router.post('/api/crm/products/requests', requireStaffAuth, requirePermission('settings', 'create'), (req, res) => {
    if (!guard(req, res)) return;
    const { request_code, proposed_name, brand, specifications, unit, category, supplier_name, image_url, reason } = req.body || {};
    if (!request_code || !proposed_name || !reason) {
      return res.status(400).json({ ok: false, error: 'کد درخواست، نام پیشنهادی و دلیل الزامی است.' });
    }
    const actor = actorOf(req);
    handle(res, async () => {
      const data = await transaction((c) => createProductRequest(c, {
        id: `prodreq-${crypto.randomUUID()}`, requestCode: request_code, proposedName: proposed_name, brand: brand ?? null,
        specifications: specifications ?? null, unit: unit ?? null, category: category ?? null, supplierName: supplier_name ?? null,
        imageUrl: image_url ?? null, reason, actorUserId: actor.userId, actorName: actor.name,
      }));
      return { status: 201, body: { ok: true, data } };
    });
  });

  router.patch('/api/crm/products/requests/:id', requireStaffAuth, requirePermission('settings', 'edit'), (req, res) => {
    if (!guard(req, res)) return;
    const { status, reviewed_by_name, rejection_reason, sepidar_product_id, note } = req.body || {};
    const actor = actorOf(req);
    handle(res, async () => ({
      body: { ok: true, data: await transaction((c) => updateProductRequest(c, req.params.id, {
        status, reviewedByName: reviewed_by_name, rejectionReason: rejection_reason, sepidarProductId: sepidar_product_id,
        note, actorUserId: actor.userId, actorName: actor.name,
      })) },
    }));
  });

  // ==================== INVENTORY DISCREPANCIES ====================
  router.get('/api/crm/inventory/discrepancies', requireStaffAuth, requirePermission('supply', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listDiscrepancies(c)) } }));
  });

  router.post('/api/crm/inventory/discrepancies', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
    if (!guard(req, res)) return;
    const { discrepancy_code, sku, location_id, system_qty, physical_qty, reason_category, reason_details } = req.body || {};
    if (!discrepancy_code || !sku || physical_qty === undefined || !reason_category) {
      return res.status(400).json({ ok: false, error: 'تمام فیلدهای مغایرت الزامی است.' });
    }
    const actor = actorOf(req);
    handle(res, async () => {
      const data = await transaction((c) => createDiscrepancy(c, {
        id: `disc-${crypto.randomUUID()}`, discrepancyCode: discrepancy_code, sku, locationId: location_id ?? null,
        physicalQty: physical_qty, systemQty: system_qty, reasonCategory: reason_category,
        reasonDetails: reason_details ?? '', reporterUserId: actor.userId, reporterName: actor.name,
      }));
      return { status: 201, body: { ok: true, data } };
    });
  });

  // ==================== WAREHOUSE EXIT CHECKS ====================
  router.get('/api/crm/warehouse/exit-checks', requireStaffAuth, requirePermission('shipping', 'view'), (req, res) => {
    if (!guard(req, res)) return;
    handle(res, async () => ({ body: { ok: true, data: await transaction((c) => listExitChecks(c)) } }));
  });

  router.post('/api/crm/warehouse/exit-checks', requireStaffAuth, requirePermission('shipping', 'create'), (req, res) => {
    if (!guard(req, res)) return;
    const { check_code, order_id, shipment_id, checked_by_name, items_passed, items_failed, failure_reason, note } = req.body || {};
    if (!check_code || !order_id || !shipment_id) {
      return res.status(400).json({ ok: false, error: 'کد بررسی، سفارش و مرسوله الزامی است.' });
    }
    const actor = actorOf(req);
    handle(res, async () => {
      // Item count and verdict are derived by the server; the client supplies only the counts.
      const data = await transaction((c) => createExitCheck(c, {
        id: `exit-${crypto.randomUUID()}`, checkCode: check_code, orderId: order_id, shipmentId: shipment_id,
        passedLines: items_passed, failedLines: items_failed, failureReason: failure_reason ?? null, note: note ?? null,
        checkerUserId: actor.userId, checkerName: checked_by_name || actor.name,
      }));
      return { status: 201, body: { ok: true, data } };
    });
  });

  return router;
}
