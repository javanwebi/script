// Real-service tests for the PostgreSQL warehouse and fulfillment layer (server/warehouseService.ts).
// They run on an isolated, disposable local PostgreSQL database and call the production service
// functions inside real transactions. Every SKU and code is unique to the run, so fixtures never mix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { database, closeDatabase, transaction } from '../../server/db/connection.ts';
import { createReservation, CRM_NATIVE_INVENTORY_BINDING } from '../server/inventoryReservationService.ts';
import {
  adjustStock, createDiscrepancy, createExitCheck, createLocation, createProductRequest, createReceipt,
  latestExitCheckPassed, listLedger, updateProductRequest, WarehouseError,
} from '../server/warehouseService.ts';

function configureIsolatedDatabase() {
  const url = new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL || 'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'warehouse tests run only on local disposable PostgreSQL');
  assert.equal(url.pathname, '/sanatpish_crm');
  Object.assign(process.env, {
    DATABASE_URL: url.toString(), DATA_BACKEND: 'postgres', DATABASE_SCHEMA: 'crm',
    DATABASE_ENV: 'test', DATABASE_SSL: 'disable', CRM_RUNTIME_BACKEND: 'postgres', CRM_PREVIEW_MODE: '0',
  });
}

const actor = { actorUserId: 'ci-user', actorName: 'کاربر آزمون' };
const checker = { checkerUserId: 'ci-user', checkerName: 'کاربر آزمون' };
const uid = () => randomUUID().slice(0, 8);

async function withTx<T>(run: (c: any) => Promise<T>): Promise<T> {
  return transaction((c) => run(c));
}

async function expectWarehouseError(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WarehouseError, 'expected WarehouseError, got ' + (error as Error)?.message);
    assert.equal(error.code, code);
    return true;
  });
}

async function seedStock(sku: string, quantity: number) {
  await withTx((c) => createReceipt(c, {
    id: 'rcpt-' + uid(), receiptCode: 'RC-' + uid(), warehouseName: 'WH-CI', receiptDate: '2026-12-01',
    ...actor, items: [{ itemId: 'rit-' + uid(), sku, title: 'کالای آزمون', receivedQty: quantity, expectedQty: quantity }],
  }));
}

test.before(() => configureIsolatedDatabase());
test.after(async () => { await closeDatabase(); });

test('receipt posts quantity_after computed under the SKU lock', async () => {
  const sku = 'WH-RCPT-' + uid();
  const receiptCode = 'RC-' + uid();
  const result = await withTx((c) => createReceipt(c, {
    id: 'rcpt-' + uid(), receiptCode, warehouseName: 'WH-CI', receiptDate: '2026-12-02', ...actor,
    items: [
      { itemId: 'rit-a-' + uid(), sku, title: 'الف', receivedQty: 4, expectedQty: 4 },
      { itemId: 'rit-b-' + uid(), sku, title: 'ب', receivedQty: 6, expectedQty: 6 },
    ],
  }));
  assert.equal(result.items.length, 2);
  const ledger = await withTx((c) => listLedger(c, sku, 10));
  const afters = ledger.map((row: any) => row.quantity_after).sort((a: number, b: number) => a - b);
  assert.deepEqual(afters, [4, 10], 'running balance must be exact for each receipt line');
  await expectWarehouseError(withTx((c) => createReceipt(c, {
    id: 'rcpt-dup-' + uid(), receiptCode, warehouseName: 'WH-CI', receiptDate: '2026-12-02', ...actor,
    items: [{ itemId: 'rit-dup-' + uid(), sku, title: 'دوباره', receivedQty: 1 }],
  })), 'RECEIPT_DUPLICATE');
});

test('locations reject duplicate codes', async () => {
  const code = 'LOC-' + uid();
  await withTx((c) => createLocation(c, { id: 'loc-' + uid(), locationCode: code, warehouseName: 'WH-CI' }));
  await expectWarehouseError(withTx((c) => createLocation(c, { id: 'loc-' + uid(), locationCode: code, warehouseName: 'WH-CI' })), 'LOCATION_DUPLICATE');
});

test('adjustments may not push physical stock below active reservations', async () => {
  const sku = 'WH-ADJ-' + uid();
  await seedStock(sku, 5);
  await withTx((c) => createReservation(c, { binding: CRM_NATIVE_INVENTORY_BINDING, reservationCode: 'RES-' + uid(), sku, quantity: '3' }));
  await expectWarehouseError(withTx((c) => adjustStock(c, { sku, quantityDelta: -3, reason: 'کسری', ...actor })), 'ADJUSTMENT_BELOW_RESERVATIONS');
  const ok = await withTx((c) => adjustStock(c, { sku, quantityDelta: -2, reason: 'کسری مجاز', ...actor }));
  assert.equal(ok.quantity_after, 3);
});

test('concurrent adjustments serialize: exactly the allowed number succeed', async () => {
  const sku = 'WH-CONC-' + uid();
  await seedStock(sku, 5);
  await withTx((c) => createReservation(c, { binding: CRM_NATIVE_INVENTORY_BINDING, reservationCode: 'RES-' + uid(), sku, quantity: '3' }));
  // Ten parallel write-offs of 1 unit. Only two can keep physical stock at or above the reserved 3.
  const attempts = await Promise.allSettled(Array.from({ length: 10 }, () =>
    withTx((c) => adjustStock(c, { sku, quantityDelta: -1, reason: 'هم‌زمان', ...actor }))));
  const succeeded = attempts.filter((a) => a.status === 'fulfilled').length;
  const rejected = attempts.filter((a) => a.status === 'rejected');
  assert.equal(succeeded, 2);
  assert.ok(rejected.every((a: any) => a.reason.code === 'ADJUSTMENT_BELOW_RESERVATIONS'));
  const ledger = await withTx((c) => listLedger(c, sku, 50));
  const last = ledger[0];
  assert.equal(last.quantity_after, 3, 'final physical stock must equal the reserved quantity');
});

test('discrepancy derives the system quantity and rejects a stale client value', async () => {
  const sku = 'WH-DISC-' + uid();
  await seedStock(sku, 7);
  await expectWarehouseError(withTx((c) => createDiscrepancy(c, {
    id: 'disc-' + uid(), discrepancyCode: 'DISC-' + uid(), sku, physicalQty: 5, systemQty: 9,
    reasonCategory: 'damage', reasonDetails: 'شکستگی', reporterUserId: 'u', reporterName: 'n',
  })), 'DISCREPANCY_SYSTEM_QTY_MISMATCH');
  const row = await withTx((c) => createDiscrepancy(c, {
    id: 'disc-' + uid(), discrepancyCode: 'DISC-' + uid(), sku, physicalQty: 0, systemQty: 7,
    reasonCategory: 'theft', reasonDetails: 'گم‌شده', reporterUserId: 'u', reporterName: 'n',
  }));
  assert.equal(Number(row.system_qty), 7);
  assert.equal(Number(row.physical_qty), 0);
  assert.equal(Number(row.difference_qty), -7);
  await expectWarehouseError(withTx((c) => createDiscrepancy(c, {
    id: 'disc-' + uid(), discrepancyCode: 'DISC-' + uid(), sku, physicalQty: 7,
    reasonCategory: 'other', reasonDetails: 'بدون اختلاف', reporterUserId: 'u', reporterName: 'n',
  })), 'NO_DIFFERENCE');
});

test('product request transitions are validated on the locked row and recorded in history', async () => {
  const id = 'prodreq-' + uid();
  await withTx((c) => createProductRequest(c, {
    id, requestCode: 'PR-' + uid(), proposedName: 'کالای آزمون ' + uid(), reason: 'نیاز پروژه', ...actor,
  }));
  await expectWarehouseError(withTx((c) => updateProductRequest(c, id, { status: 'approved', ...actor })), 'INVALID_TRANSITION');
  const moved = await withTx((c) => updateProductRequest(c, id, { status: 'under_review', ...actor }));
  assert.equal(moved.status, 'under_review');
  const history = await database().query('SELECT from_status, to_status FROM crm.product_approval_history WHERE request_id = $1', [id]);
  assert.deepEqual(history.rows, [{ from_status: 'pending_identification', to_status: 'under_review' }]);
});

test('exit check verdict is server-derived from shipment lines and gates departure state', async () => {
  const orderId = 'ord-wh-' + uid();
  const shipmentId = 'shp-wh-' + uid();
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO crm.orders(id, order_number, source_system, channel, customer_name, currency, subtotal, discount, tax_enabled,
         tax_percent, tax_amount, shipping_cost, payable_amount, payment_terms_summary, payment_method, financial_status,
         supply_status, shipping_status, status, price_locked, created_by, created_at, updated_at, revision)
       VALUES($1,$2,'crm','manual','مشتری آزمون','TOMAN',100,0,false,0,0,0,100,'نقدی','cash','unpaid','pending_check','preparing','draft',false,'ci',now(),now(),0)`,
      [orderId, 'N-' + uid()]
    );
    await client.query(
      `INSERT INTO crm.shipments(id, code, order_id, order_number, customer_name, method, shipping_cost, recipient_name,
         recipient_phone, delivery_address, status, is_partial, created_by, created_at, updated_at)
       VALUES($1,$2,$3,$4,'مشتری آزمون','in_person_pickup',0,'گیرنده','09120000000','-','ready',false,'ci',now(),now())`,
      [shipmentId, 'S-' + uid(), orderId, 'N-1']
    );
    await client.query(
      `INSERT INTO crm.shipments_items(parent_id, position, order_item_id, sku, title, quantity)
       VALUES($1,0,'oi-1','SKU-A','الف',1),($1,1,'oi-2','SKU-B','ب',2)`,
      [shipmentId]
    );
    await client.query('COMMIT');
  } finally {
    client.release();
  }

  assert.equal(await withTx((c) => latestExitCheckPassed(c, shipmentId)), false, 'no check means no departure');
  await expectWarehouseError(withTx((c) => createExitCheck(c, {
    id: 'exit-' + uid(), checkCode: 'EX-' + uid(), orderId, shipmentId, passedLines: 1, failedLines: 0, ...checker,
  })), 'EXIT_CHECK_COUNT_MISMATCH');
  await expectWarehouseError(withTx((c) => createExitCheck(c, {
    id: 'exit-' + uid(), checkCode: 'EX-' + uid(), orderId: 'other-order', shipmentId, passedLines: 2, failedLines: 0, ...checker,
  })), 'EXIT_CHECK_SHIPMENT_MISMATCH');
  const failed = await withTx((c) => createExitCheck(c, {
    id: 'exit-' + uid(), checkCode: 'EX-' + uid(), orderId, shipmentId, passedLines: 1, failedLines: 1,
    failureReason: 'مغایرت', ...checker,
  }));
  assert.equal(failed.status, 'failed');
  assert.equal(await withTx((c) => latestExitCheckPassed(c, shipmentId)), false);
  const passed = await withTx((c) => createExitCheck(c, {
    id: 'exit-' + uid(), checkCode: 'EX-' + uid(), orderId, shipmentId, passedLines: 2, failedLines: 0, ...checker,
  }));
  assert.equal(passed.status, 'passed');
  assert.equal(passed.items_checked, 2, 'item count comes from shipment lines, not the client');
  assert.equal(await withTx((c) => latestExitCheckPassed(c, shipmentId)), true);
});
