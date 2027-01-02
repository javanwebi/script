// Real-service tests for the PostgreSQL warehouse and fulfillment layer (server/warehouseService.ts).
// They run on an isolated, disposable local PostgreSQL database and call the production service
// functions inside real transactions. Every SKU and code is unique to the run, so fixtures never mix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { database, closeDatabase, transaction } from '../../server/db/connection.ts';
import { createReservation, releaseReservation, CRM_NATIVE_INVENTORY_BINDING, sellableStock } from '../server/inventoryReservationService.ts';
import { readInventoryReconciliation } from '../server/inventoryReconciliationService.ts';
import { linkOfficialStockCommitmentToInvoice, OfficialCommitmentError } from '../server/officialStockCommitmentService.ts';
import { orderFinancialEvidence, financialStatusFromEvidence } from '../server/orderFinancialEvidence.ts';
import { assertExitAuthorized, OrderWorkflowError } from '../server/orderWorkflow.ts';
import {
  adjustStock, createDiscrepancy, createExitCheck, createPendingExitCheck, createLocation, createProductRequest, createReceipt,
  latestExitCheckPassed, dispatchShipment, recordShipmentDelivery, claimCustomerReturn, releaseCustomerReturnClaim, listLedger, updateProductRequest, listQuarantineHolds, createQuarantineHold, resolveQuarantineHold, receiveCustomerReturn, resolveDiscrepancy, readShipmentExitLines, WarehouseError,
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
const continuousFixtureId = uid();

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


const sepidarTestBinding='a'.repeat(64);
async function ensureSepidarProduct(sku:string,title='کالای آزمون',unit='عدد'){
 await withTx(async c=>{
  await c.query(`INSERT INTO crm.sepidyar_v1_sync_config(id,source_binding,origin,resources,encrypted_credentials,enabled,generation,state)
    VALUES(1,$1,'https://ci.invalid',ARRAY['products']::text[],'ci',true,1,'ok')
    ON CONFLICT(id) DO UPDATE SET source_binding=EXCLUDED.source_binding,origin=EXCLUDED.origin,resources=EXCLUDED.resources,
      encrypted_credentials='ci',enabled=true,generation=1,state='ok'`,[sepidarTestBinding]);
  await c.query(`INSERT INTO crm.sepidyar_v1_sync_resource_state(source_binding,resource,generation,state,last_success_at)
    VALUES($1,'products',1,'ok',now())
    ON CONFLICT(source_binding,resource) DO UPDATE SET generation=1,state='ok',last_success_at=now()`,[sepidarTestBinding]);
  await c.query(`INSERT INTO crm.sepidyar_v1_products(source_binding,external_id,code,title,unit_title,unit_ref,sellable,is_active,generation,read_at)
    VALUES($1,$2,$3,$4,$5,1,true,true,1,now())`,[sepidarTestBinding,String(Date.now()*1000+Math.floor(Math.random()*1000)),sku,title,unit]);
 });
}

async function seedStock(sku: string, quantity: number) {
  await ensureSepidarProduct(sku);
  await withTx((c) => createReceipt(c, {
    id: 'rcpt-' + uid(), receiptCode: 'RC-' + uid(), warehouseName: 'WH-CI', receiptDate: '2026-12-01',
    ...actor, items: [{ itemId: 'rit-' + uid(), sku, title: 'کالای آزمون', unit:'عدد', receivedQty: quantity, expectedQty: quantity }],
  }));
}

test.before(() => configureIsolatedDatabase());
test.after(async () => { await closeDatabase(); });

test('inventory reconciliation keeps official, physical, dispatch, delivery, reservation and quarantine quantities distinct',async()=>{
 const suffix=uid(),sku='RECON-'+suffix,title='کالای تطبیق '+suffix,warehouse='WH-RECON-'+suffix;
 await ensureSepidarProduct(sku,title,'عدد');
 const location=await withTx(c=>createLocation(c,{id:'loc-recon-'+suffix,locationCode:'LOC-'+suffix,warehouseName:warehouse}));
 const product=await withTx(async c=>(await c.query("SELECT external_id FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND code=$2 ORDER BY external_id DESC LIMIT 1",[sepidarTestBinding,sku])).rows[0]);
 const stockRef=String(Date.now()*1000+Math.floor(Math.random()*1000)),itemRef=String(product.external_id),fiscal='1405';
 await withTx(async c=>{
  await c.query("UPDATE crm.sepidyar_v1_sync_config SET resources=ARRAY['products','warehouses','stockSummary','quotations','invoices']::text[],generation=1,state='ok' WHERE id=1 AND source_binding=$1",[sepidarTestBinding]);
  for(const resource of ['products','warehouses','stockSummary','quotations','invoices']){
   await c.query(`INSERT INTO crm.sepidyar_v1_sync_resource_state(source_binding,resource,generation,state,last_success_at)
    VALUES($1,$2,1,'ok',now()) ON CONFLICT(source_binding,resource) DO UPDATE SET generation=1,state='ok',last_success_at=now()`,[sepidarTestBinding,resource]);
  }
  await c.query(`INSERT INTO crm.sepidyar_v1_warehouses(source_binding,external_id,code,title,is_active,generation,read_at)
   VALUES($1,$2,$3,$4,true,1,now()) ON CONFLICT(source_binding,external_id) DO UPDATE SET title=EXCLUDED.title,is_active=true,generation=1,read_at=now()`,
   [sepidarTestBinding,stockRef,Number(stockRef),warehouse]);
  await c.query(`INSERT INTO crm.sepidyar_v1_stock_balances(source_binding,external_id,item_ref,warehouse_ref,tracing_ref,unit_ref,fiscal_year_ref,
    input_quantity,output_quantity,quantity,sale_quantity,sale_with_reserve_quantity,feed_from_closing_operation,item_code,item_title,stock_code,stock_title,unit_title,fiscal_year_title,generation,read_at)
   VALUES($1,$2,$3,$4,NULL,1,$5,20,0,20,20,20,false,$6,$7,$8,$8,'عدد','سال ۱۴۰۵',1,now())`,
   [sepidarTestBinding,String(Date.now()*1000+Math.floor(Math.random()*1000)),itemRef,stockRef,fiscal,sku,title,warehouse]);
  await c.query(`INSERT INTO crm.official_stock_commitments(id,source_binding,reservation_code,origin_type,origin_id,contact_id,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title,quantity,status,expires_at)
   VALUES($1,$2,$3,'warehouse_hold',$4,$5,$6,$7,$8,'','عدد',4,'active',now()+interval '1 hour')`,
   ['osc-recon-'+suffix,sepidarTestBinding,'RSV-RECON-'+suffix,'order-recon-'+suffix,'contact-recon-'+suffix,itemRef,stockRef,fiscal]);
 });
 await withTx(c=>createReceipt(c,{id:'receipt-recon-'+suffix,receiptCode:'RC-RECON-'+suffix,warehouseName:warehouse,receiptDate:'2027-01-02',...actor,
  items:[{itemId:'receipt-item-recon-'+suffix,sku,title,unit:'عدد',expectedQty:12,receivedQty:12,locationId:String(location.id)}]}));
 await withTx(c=>createReservation(c,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:'RSV-RECON-INT-'+suffix,sku,quantity:3,locationId:String(location.id),reservedByUserId:actor.actorUserId,reservedByName:actor.actorName}));
 await withTx(c=>createQuarantineHold(c,{sku,quantity:2,locationId:String(location.id),reason:'قرنطینه fixture گزارش تطبیقی',referenceId:'Q-RECON-'+suffix,...actor}));
 await withTx(async c=>{
  await c.query(`INSERT INTO crm.inventory_stock_ledger(source_binding,sku,location_id,warehouse_name,event_type,quantity_delta,quantity_after,reference_type,reference_id,reason,note)
   SELECT $1,$2,NULL,'خروج فیزیکی مرسوله','ship',-2,
    (SELECT SUM(quantity_delta)-2 FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND sku=$2),
    'shipment',$3,'خروج fixture',jsonb_build_object('shipmentId',$3::text,'orderId',$4::text,'contactId',$5::text,'quantity',2)::text`,
   [CRM_NATIVE_INVENTORY_BINDING,sku,'shipment-recon-'+suffix,'order-recon-'+suffix,'contact-recon-'+suffix]);
  await c.query(`INSERT INTO crm.inventory_stock_ledger(source_binding,sku,warehouse_name,event_type,quantity_delta,quantity_after,reference_type,reference_id,reason,note)
   VALUES($1,$2,'شاهد تحویل مشتری','count',0,
    (SELECT SUM(quantity_delta) FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND sku=$2),
    'shipment_delivery',$3,'تحویل fixture',$4)`,
   [CRM_NATIVE_INVENTORY_BINDING,sku,'shipment-recon-'+suffix+':delivery-'+suffix,JSON.stringify({shipmentId:'shipment-recon-'+suffix,deliveryId:'delivery-'+suffix,sku,deliveredQuantity:'1',orderId:'order-recon-'+suffix,contactId:'contact-recon-'+suffix,proofReference:'POD-'+suffix,deliveredAt:new Date().toISOString()})]);
  await c.query(`INSERT INTO crm.inventory_stock_ledger(source_binding,sku,warehouse_name,event_type,quantity_delta,quantity_after,reference_type,reference_id,reason,note)
   VALUES($1,$2,'قرنطینه مرجوعی مشتری','return',1,
    (SELECT SUM(quantity_delta)+1 FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND sku=$2),
    'customer_return',$3,'مرجوعی fixture',$4)`,
   [CRM_NATIVE_INVENTORY_BINDING,sku,'return-recon-'+suffix+':'+sku,JSON.stringify({returnId:'return-recon-'+suffix,orderId:'order-recon-'+suffix,contactId:'contact-recon-'+suffix,sku,customerReturn:true,quarantine:true})]);
 });
 const report=await withTx(c=>readInventoryReconciliation(c,sepidarTestBinding));
 const official=report.official.rows.find((row:any)=>row.code===sku&&row.warehouse===warehouse);
 const internal=report.internal.rows.find((row:any)=>row.sku===sku&&row.locationId===String(location.id));
 const movement=report.skuMovements.find((row:any)=>row.sku===sku);
 assert.equal(report.official.fresh,true);
 assert.equal(report.official.generation,'1');
 assert.equal(official.officialPhysical,'20');
 assert.equal(official.officialReservedAndCommitments,'4');
 assert.equal(official.officialSellable,'16');
 assert.equal(official.internalPhysicalMatched,'12');
 assert.equal(official.internalMatch,'exact_sku_warehouse_unit');
 assert.equal(internal.physicalInternal,'12');
 assert.equal(internal.activeReserved,'3');
 assert.equal(internal.quarantine,'2');
 assert.equal(internal.sellable,'7');
 assert.equal(movement.actualDispatchedSkuTotal,'2');
 assert.equal(movement.documentedDeliveredSkuTotal,'1');
 assert.equal(movement.customerReturnsReceivedSkuTotal,'1');
 assert.equal(movement.dispatchWarehouseAttribution,'not_available_in_current_shipment_ledger');
 assert.equal(movement.deliveryWarehouseAttribution,'not_available_in_current_delivery_evidence');
});
test('receipt posts quantity_after computed under the SKU lock', async () => {
  const sku = 'WH-RCPT-' + uid();
  const receiptCode = 'RC-' + uid();
  await ensureSepidarProduct(sku);
  const result = await withTx((c) => createReceipt(c, {
    id: 'rcpt-' + uid(), receiptCode, warehouseName: 'WH-CI', receiptDate: '2026-12-02', ...actor,
    items: [
      { itemId: 'rit-a-' + uid(), sku, title: 'کالای آزمون', unit:'عدد', receivedQty: 4, expectedQty: 4 },
      { itemId: 'rit-b-' + uid(), sku, title: 'کالای آزمون', unit:'عدد', receivedQty: 6, expectedQty: 6 },
    ],
  }));
  assert.equal(result.items.length, 2);
  const ledger = await withTx((c) => listLedger(c, sku, 10));
  const afters = ledger.map((row: any) => row.quantity_after).sort((a: number, b: number) => a - b);
  assert.deepEqual(afters, [4, 10], 'running balance must be exact for each receipt line');
  await expectWarehouseError(withTx((c) => createReceipt(c, {
    id: 'rcpt-dup-' + uid(), receiptCode, warehouseName: 'WH-CI', receiptDate: '2026-12-02', ...actor,
    items: [{ itemId: 'rit-dup-' + uid(), sku, title: 'کالای آزمون', unit:'عدد', receivedQty: 1, expectedQty:1 }],
  })), 'RECEIPT_DUPLICATE');
});


test('receipt rejects a title or unit that differs from the current official Sepidar product',async()=>{
 const sku='WH-ID-'+uid();await ensureSepidarProduct(sku,'کالای مرجع','متر');
 await expectWarehouseError(withTx(c=>createReceipt(c,{id:'rcpt-'+uid(),receiptCode:'RC-'+uid(),warehouseName:'WH-CI',...actor,
  items:[{itemId:'rit-'+uid(),sku,title:'کالای اشتباه',unit:'متر',expectedQty:2,receivedQty:2}]})),'SEPIDAR_ITEM_TITLE_MISMATCH');
 await expectWarehouseError(withTx(c=>createReceipt(c,{id:'rcpt-'+uid(),receiptCode:'RC-'+uid(),warehouseName:'WH-CI',...actor,
  items:[{itemId:'rit-'+uid(),sku,title:'کالای مرجع',unit:'عدد',expectedQty:2,receivedQty:2}]})),'SEPIDAR_ITEM_UNIT_MISMATCH');
});
test('condition-noted receipt lines are held from sellable stock until quarantine disposition',async()=>{
 const sku='WH-QRC-'+uid();await ensureSepidarProduct(sku);
 const receipt=await withTx(c=>createReceipt(c,{id:'rcpt-'+uid(),receiptCode:'RC-'+uid(),warehouseName:'WH-CI',...actor,
  items:[{itemId:'rit-'+uid(),sku,title:'کالای آزمون',unit:'عدد',expectedQty:5,receivedQty:5,conditionNote:'بسته‌بندی آسیب‌دیده'}]}));
 assert.equal(receipt.quarantinedReservationIds.length,1);
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'0');
 const holds=await withTx(c=>listQuarantineHolds(c));
 const hold=holds.find((x:any)=>x.id===receipt.quarantinedReservationIds[0]);
 assert.ok(hold);
 await withTx(c=>resolveQuarantineHold(c,{id:String(hold.id),action:'release',reason:'کنترل کیفیت و تأیید سلامت',...actor}));
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'5');
});
test('quarantine supplier return removes physical stock once and releases the hold atomically',async()=>{
 const sku='WH-QRET-'+uid();await seedStock(sku,8);
 const hold=await withTx(c=>createQuarantineHold(c,{sku,quantity:2,kind:'supplier_return',supplierName:'تأمین‌کننده آزمون',supplierReference:'PO-'+uid(),reason:'کالای معیوب',referenceId:'Q-'+uid(),...actor}));
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'6');
 await withTx(c=>resolveQuarantineHold(c,{id:String(hold.id),action:'return',reason:'مرجوعی به تأمین‌کننده',...actor}));
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'6');
 const ledger=await withTx(c=>listLedger(c,sku,20));
 assert.equal(ledger.filter((x:any)=>x.event_type==='return').length,1);
});

test('customer return receipt is blocked until an order-bound delivered claim exists',async()=>{
 const sku='WH-CRET-'+uid();await ensureSepidarProduct(sku);
 const input={returnId:'RET-'+uid(),orderId:'missing-order-'+uid(),contactId:'contact-ci',items:[{sku,quantity:2}],...actor};
 await expectWarehouseError(withTx(c=>receiveCustomerReturn(c,input)),'RETURN_CLAIM_REQUIRED');
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'0');
 const ledger=await withTx(c=>listLedger(c,sku,20));
 assert.equal(ledger.filter((row:any)=>row.reference_type==='customer_return').length,0);
});
test('manual quarantine cannot be finalized as a supplier return without supplier identity',async()=>{
 const sku='WH-QMAN-'+uid();await seedStock(sku,4);
 const hold=await withTx(c=>createQuarantineHold(c,{sku,quantity:1,reason:'بررسی کیفیت',referenceId:'MAN-'+uid(),...actor}));
 await expectWarehouseError(withTx(c=>resolveQuarantineHold(c,{id:String(hold.id),action:'return',reason:'ارسال به تأمین‌کننده',...actor})),'SUPPLIER_RETURN_METADATA_REQUIRED');
 await withTx(c=>resolveQuarantineHold(c,{id:String(hold.id),action:'release',reason:'بازگشت به موجودی پس از بررسی',...actor}));
});

test('discrepancy correction is blocked when it would consume stock reserved for orders',async()=>{
 const sku='WH-DISCRSV-'+uid();await seedStock(sku,5);
 await withTx(c=>createReservation(c,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:'R-'+uid(),sku,quantity:3}));
 const row=await withTx(c=>createDiscrepancy(c,{id:'disc-'+uid(),discrepancyCode:'D-'+uid(),sku,physicalQty:1,reasonCategory:'damage',reasonDetails:'کسری فیزیکی',reporterUserId:actor.actorUserId,reporterName:actor.actorName}));
 await expectWarehouseError(withTx(c=>resolveDiscrepancy(c,{id:row.id,action:'approve',reason:'تأیید شمارش',...actor})),'DISCREPANCY_RESERVED_STOCK_PROTECTED');
});

test('discrepancy correction rejects a stale physical baseline instead of applying an outdated count',async()=>{
 const sku='WH-DISCSTALE-'+uid();await seedStock(sku,5);
 const row=await withTx(c=>createDiscrepancy(c,{id:'disc-'+uid(),discrepancyCode:'D-'+uid(),sku,physicalQty:7,reasonCategory:'other',reasonDetails:'شمارش',reporterUserId:actor.actorUserId,reporterName:actor.actorName}));
 await withTx(c=>adjustStock(c,{sku,quantityDelta:1,reason:'ثبت رسید همزمان',...actor}));
 await expectWarehouseError(withTx(c=>resolveDiscrepancy(c,{id:row.id,action:'approve',reason:'تأیید شمارش قدیمی',...actor})),'DISCREPANCY_STALE');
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
  const investigating=await withTx(c=>resolveDiscrepancy(c,{id:row.id,action:'investigate',reason:'بازشماری توسط مسئول انبار',...actor}));
  assert.equal(investigating.status,'investigating');
  const approved=await withTx(c=>resolveDiscrepancy(c,{id:row.id,action:'approve',reason:'تأیید شمارش فیزیکی و اصلاح موجودی',...actor}));
  assert.equal(approved.status,'resolved');
  assert.equal(Number(approved.adjustment_ledger_id)>0,true);
  const after=await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku));
  assert.equal(after,'0');
  await expectWarehouseError(withTx(c=>resolveDiscrepancy(c,{id:row.id,action:'approve',reason:'تلاش تکراری',...actor})),'DISCREPANCY_ALREADY_DECIDED');
  await expectWarehouseError(withTx((c) => createDiscrepancy(c, {
    id: 'disc-' + uid(), discrepancyCode: 'DISC-' + uid(), sku, physicalQty: 0, systemQty: 0,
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


test('pending exit check derives the required line count from the locked persisted shipment', async () => {
  const orderId='ord-pending-'+uid(), shipmentId='shp-pending-'+uid();
  const client=await database().connect();
  try{
    await client.query(`
      INSERT INTO crm.orders(id,order_number,source_system,channel,customer_name,currency,subtotal,discount,tax_enabled,
        tax_percent,tax_amount,shipping_cost,payable_amount,payment_terms_summary,payment_method,financial_status,
        supply_status,shipping_status,status,price_locked,created_by,created_at,updated_at,revision)
      VALUES($1,$2,'crm','manual','مشتری آزمون','TOMAN',100,0,false,0,0,0,100,'نقدی','cash','unpaid','pending_check','preparing','draft',false,'ci',now(),now(),0)`,
      [orderId,'N-'+uid()]);
    await client.query(`
      INSERT INTO crm.shipments(id,code,order_id,order_number,customer_name,method,shipping_cost,recipient_name,
        recipient_phone,delivery_address,status,is_partial,created_by,created_at,updated_at)
      VALUES($1,$2,$3,$4,'مشتری آزمون','freight',0,'گیرنده','09120000000','-','ready',false,'ci',now(),now())`,
      [shipmentId,'S-'+uid(),orderId,'N-1']);
    await client.query(`INSERT INTO crm.shipments_items(parent_id,position,order_item_id,sku,title,quantity)
      VALUES($1,0,'line-1','SKU-1','کالای ۱',1),($1,1,'line-2','SKU-2','کالای ۲',2)`,[shipmentId]);
    await client.query('BEGIN');
    await assert.rejects(createPendingExitCheck(client,{
      id:'exit-pending-bad-'+uid(),checkCode:'EX-'+uid(),orderId,shipmentId,
      checkedLines:1,passedLines:1,failedLines:0,checkerUserId:'ci',checkerName:'آزمون'
    }),(e:any)=>e instanceof WarehouseError&&e.code==='EXIT_CHECK_COUNT_MISMATCH');
    await client.query('ROLLBACK');
    const result=await withTx(c=>createPendingExitCheck(c,{
      id:'exit-pending-'+uid(),checkCode:'EX-'+uid(),orderId,shipmentId,
      checkedLines:2,passedLines:1,failedLines:1,failureReason:'مغایرت فیزیکی',checkerUserId:'ci',checkerName:'آزمون'
    }));
    assert.equal(result.items_checked,2);
    assert.equal(result.status,'pending');
    assert.equal(result.items_failed,1);
  }finally{client.release();}
});

test('exit check validates every shipment line against the original order identity, unit and physical quantity',async()=>{
 const orderId='ord-line-'+uid(),shipmentId='shp-line-'+uid();
 const client=await database().connect();
 const lineA={id:'line-a-'+uid(),sku:'SKU-LA-'+uid(),brand:'برند الف',size:'۲۰',model:'مدل الف',title:'کالای الف',unit:'متر',accounting_code:'ACC-A',vitrin_code:'VT-A',quantity:'2'};
 const lineB={id:'line-b-'+uid(),sku:'SKU-LB-'+uid(),brand:'برند ب',size:'۳۰',model:'مدل ب',title:'کالای ب',unit:'عدد',accounting_code:'ACC-B',vitrin_code:'VT-B',quantity:'1'};
 try{
  await client.query(`INSERT INTO crm.orders(id,order_number,source_system,channel,customer_name,currency,subtotal,discount,tax_enabled,tax_percent,tax_amount,shipping_cost,payable_amount,payment_terms_summary,payment_method,financial_status,supply_status,shipping_status,status,price_locked,created_by,created_at,updated_at,revision)
   VALUES($1,$2,'crm','manual','مشتری آزمون','TOMAN',100,0,false,0,0,0,100,'نقدی','cash','unpaid','pending_check','preparing','draft',false,'ci',now(),now(),0)`,[orderId,'N-'+uid()]);
  for(const [position,line] of [[0,lineA],[1,lineB]] as const){
   await client.query(`INSERT INTO crm.orders_items(parent_id,position,id,sku,accounting_code,vitrin_code,brand,size,model,title,quantity,unit,unit_price,total_price,price_source,supplied_quantity,shipped_quantity,returned_quantity,supply_status)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,1,1,'manual',0,0,0,'available')`,
    [orderId,position,line.id,line.sku,line.accounting_code,line.vitrin_code,line.brand,line.size,line.model,line.title,line.quantity,line.unit]);
  }
  await client.query(`INSERT INTO crm.shipments(id,code,order_id,order_number,customer_name,method,shipping_cost,recipient_name,recipient_phone,delivery_address,status,is_partial,created_by,created_at,updated_at)
   VALUES($1,$2,$3,$4,'مشتری آزمون','freight',0,'گیرنده','09120000000','-','ready',false,'ci',now(),now())`,[shipmentId,'S-'+uid(),orderId,'N-1']);
  await client.query(`INSERT INTO crm.shipments_items(parent_id,position,order_item_id,sku,title,quantity)
   VALUES($1,0,$2,$3,$4,$5),($1,1,$6,$7,$8,$9)`,[shipmentId,lineA.id,lineA.sku,lineA.title,lineA.quantity,lineB.id,lineB.sku,lineB.title,lineB.quantity]);
 }finally{client.release();}
 const official=await withTx(c=>readShipmentExitLines(c,shipmentId,orderId));
 assert.equal(official.length,2);
 const checks=official.map((x:any)=>({...x,counted_quantity:x.quantity,result:'passed',failure_reason:''}));
 const wrong=checks.map((x:any)=>({...x}));
 wrong[0].brand='برند دیگر';
 await expectWarehouseError(withTx(c=>createPendingExitCheck(c,{id:'exit-line-bad-'+uid(),checkCode:'EX-'+uid(),orderId,shipmentId,checkedLines:2,passedLines:2,failedLines:0,lineChecks:wrong,...checker})),'EXIT_LINE_IDENTITY_MISMATCH');
 const wrongQty=checks.map((x:any)=>({...x}));
 wrongQty[0].counted_quantity='1.5';
 await expectWarehouseError(withTx(c=>createPendingExitCheck(c,{id:'exit-line-qty-'+uid(),checkCode:'EX-'+uid(),orderId,shipmentId,checkedLines:2,passedLines:2,failedLines:0,lineChecks:wrongQty,...checker})),'EXIT_LINE_QUANTITY_MISMATCH');
 const finalChecks=checks.map((x:any)=>({...x}));
 finalChecks[1].counted_quantity='0';
 finalChecks[1].result='failed';
 finalChecks[1].failure_reason='کسری در شمارش فیزیکی';
 const saved=await withTx(c=>createPendingExitCheck(c,{id:'exit-line-ok-'+uid(),checkCode:'EX-'+uid(),orderId,shipmentId,checkedLines:2,passedLines:1,failedLines:1,lineChecks:finalChecks,failureReason:'کسری یک قلم',...checker}));
 assert.equal(saved.status,'pending');
 assert.ok(String(saved.note).includes('lineChecks'));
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


test('shipment dispatch and delivery preserve exact multi-warehouse reservation origin, unit and partial replay evidence',async()=>{
 const suffix=uid(),sku='ORIGIN-'+suffix,contact='origin-contact-'+suffix,order='origin-order-'+suffix,line='origin-line-'+suffix,shipment='origin-shipment-'+suffix;
 const whA='انبار مبدأ A '+suffix,whB='انبار مبدأ B '+suffix;
 const locA=await withTx(c=>createLocation(c,{id:'origin-loc-a-'+suffix,locationCode:'ORIGIN-A-'+suffix,warehouseName:whA}));
 const locB=await withTx(c=>createLocation(c,{id:'origin-loc-b-'+suffix,locationCode:'ORIGIN-B-'+suffix,warehouseName:whB}));
 await ensureSepidarProduct(sku,'کالای دارای مبدأ','متر');
 await withTx(c=>createReceipt(c,{id:'origin-receipt-a-'+suffix,receiptCode:'ORIGIN-RC-A-'+suffix,warehouseName:whA,receiptDate:'2027-01-02',...actor,
  items:[{itemId:'origin-ri-a-'+suffix,sku,title:'کالای دارای مبدأ',unit:'متر',expectedQty:2,receivedQty:2,locationId:String(locA.id)}]}));
 await withTx(c=>createReceipt(c,{id:'origin-receipt-b-'+suffix,receiptCode:'ORIGIN-RC-B-'+suffix,warehouseName:whB,receiptDate:'2027-01-02',...actor,
  items:[{itemId:'origin-ri-b-'+suffix,sku,title:'کالای دارای مبدأ',unit:'متر',expectedQty:4,receivedQty:4,locationId:String(locB.id)}]}));
 const client=await database().connect();
 try{
  await client.query(`INSERT INTO crm.contacts(id,source_system,name,type,owner,grade_code,payment_profile_default_method,payment_profile_cash_discount_percent,payment_profile_credit_limit,payment_profile_credit_used,payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,payment_profile_active_checks_count,payment_profile_active_checks_amount,portal_account_enabled,portal_account_site_url,portal_account_username,portal_account_status,created_at_date,raw_date,updated_at)
   VALUES($1,'crm','مشتری مبدأ آزمون','company','ci','A','cash',0,0,0,0,0,0,0,0,false,'','','not_created',now()::text,now()::text,now()::text)`,[contact]);
  await client.query(`INSERT INTO crm.orders(id,order_number,source_system,channel,contact_id,customer_name,currency,subtotal,discount,tax_enabled,tax_percent,tax_amount,shipping_cost,payable_amount,payment_terms_summary,payment_method,financial_status,supply_status,shipping_status,status,price_locked,created_by,created_at,updated_at,revision)
   VALUES($1,$2,'crm','in_person',$3,'مشتری مبدأ آزمون','TOMAN',800,0,false,0,0,0,800,'نقد','cash','paid','ready','preparing','confirmed',true,'ci',now()::text,now()::text,0)`,[order,'ORIGIN-ORD-'+suffix,contact]);
  await client.query(`INSERT INTO crm.orders_items(parent_id,position,id,sku,title,quantity,unit,unit_price,total_price,price_source,supplied_quantity,shipped_quantity,returned_quantity,supply_status)
   VALUES($1,0,$2,$3,'کالای دارای مبدأ',4,'متر',200,800,'sanatpish_catalog',0,0,0,'available')`,[order,line,sku]);
  await client.query(`INSERT INTO crm.shipments(id,code,order_id,order_number,contact_id,customer_name,method,shipping_cost,recipient_name,recipient_phone,delivery_address,status,is_partial,created_by,created_at,updated_at)
   VALUES($1,$2,$3,$4,$5,'مشتری مبدأ آزمون','freight',0,'گیرنده','09120000000','نشانی fixture','ready',true,'ci',now()::text,now()::text)`,[shipment,'ORIGIN-SH-'+suffix,order,'ORIGIN-ORD-'+suffix,contact]);
  await client.query(`INSERT INTO crm.shipments_items(parent_id,position,order_item_id,sku,title,quantity)
   VALUES($1,0,$2,$3,'کالای دارای مبدأ',4)`,[shipment,line,sku]);
 }finally{client.release();}
 const rA=await withTx(c=>createReservation(c,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:'ORIGIN-RSV-A-'+suffix,sku,quantity:'1',locationId:String(locA.id),orderId:order,contactId:contact,orderLineQuantity:'4',alreadySuppliedQuantity:'0',reservedByUserId:'warehouse-origin',reservedByName:'انبار مبدأ'}));
 const rB=await withTx(c=>createReservation(c,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:'ORIGIN-RSV-B-'+suffix,sku,quantity:'3',locationId:String(locB.id),orderId:order,contactId:contact,orderLineQuantity:'4',alreadySuppliedQuantity:'0',reservedByUserId:'warehouse-origin',reservedByName:'انبار مبدأ'}));
 assert.equal(rA.status,'active');assert.equal(rB.status,'active');
 const exit=await withTx(c=>createExitCheck(c,{id:'origin-exit-'+suffix,checkCode:'ORIGIN-EX-'+suffix,orderId:order,shipmentId:shipment,passedLines:1,failedLines:0,...checker}));
 assert.equal(exit.status,'passed');
 const dispatched=await withTx(c=>dispatchShipment(c,{shipmentId:shipment,actorUserId:'warehouse-origin',actorName:'انبار مبدأ'}));
 assert.equal(dispatched.deduplicated,false);
 const evidence=await withTx(async c=>(await c.query(`SELECT location_id,warehouse_name,quantity_delta::text,note FROM crm.inventory_stock_ledger
  WHERE source_binding=$1 AND sku=$2 AND event_type='ship' AND reference_type='shipment' AND reference_id LIKE $3 ORDER BY warehouse_name`,
  [CRM_NATIVE_INVENTORY_BINDING,sku,shipment+':'+sku+':loc:%'])).rows);
 assert.equal(evidence.length,2);
 assert.deepEqual(evidence.map((x:any)=>[x.location_id,x.warehouse_name,x.quantity_delta]).sort((a:any,b:any)=>String(a[1]).localeCompare(String(b[1]))),
  [[String(locA.id),whA,'-1'],[String(locB.id),whB,'-3']].sort((a:any,b:any)=>String(a[1]).localeCompare(String(b[1]))));
 for(const row of evidence){const meta=JSON.parse(row.note);assert.equal(meta.shipmentId,shipment);assert.equal(meta.orderId,order);assert.equal(meta.contactId,contact);assert.equal(meta.unit,'متر');assert.equal(meta.locationId,row.location_id);assert.ok(meta.reservationIds.length===1);}
 const replay=await withTx(c=>dispatchShipment(c,{shipmentId:shipment,actorUserId:'warehouse-origin',actorName:'انبار مبدأ'}));
 assert.equal(replay.deduplicated,true);
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'2','replay cannot debit twice; physical 6 minus dispatched 4');
 const deliveredAt=new Date().toISOString();
 const first=await withTx(c=>recordShipmentDelivery(c,{shipmentId:shipment,deliveryId:'origin-delivery-part-'+suffix,proofReference:'POD-ORIGIN-'+suffix,deliveredAt,items:[{sku,quantity:'1.5'}],...actor}));
 assert.equal(first.status,'in_transit');assert.equal(first.deduplicated,false);
 const deliveryRows=await withTx(async c=>(await c.query(`SELECT note FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND reference_id LIKE $2`,
  [CRM_NATIVE_INVENTORY_BINDING,shipment+':origin-delivery-part-'+suffix+':%'])).rows);
 assert.equal(deliveryRows.length,1);
 const deliveryMeta=JSON.parse(deliveryRows[0].note);
 assert.equal(deliveryMeta.unit,'متر');assert.equal(deliveryMeta.originAllocations.length,2);
 assert.deepEqual(deliveryMeta.originAllocations.map((x:any)=>x.locationId).sort(),[String(locA.id),String(locB.id)].sort());
 const deliveryReplay=await withTx(c=>recordShipmentDelivery(c,{shipmentId:shipment,deliveryId:'origin-delivery-part-'+suffix,proofReference:'POD-ORIGIN-'+suffix,deliveredAt,items:[{sku,quantity:'1.5'}],...actor}));
 assert.equal(deliveryReplay.deduplicated,true);
 await expectWarehouseError(withTx(c=>recordShipmentDelivery(c,{shipmentId:shipment,deliveryId:'origin-delivery-too-much-'+suffix,proofReference:'POD-ORIGIN-OVER-'+suffix,deliveredAt,items:[{sku,quantity:'3'}],...actor})),'DELIVERY_QUANTITY_EXCEEDS_DISPATCH');
 const unknown=await withTx(async c=>(await c.query(`SELECT count(*)::int AS n FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND sku=$2 AND event_type='ship' AND reference_type='shipment' AND reference_id LIKE $3 AND location_id IS NULL`,
  [CRM_NATIVE_INVENTORY_BINDING,sku,shipment+':'+sku+':loc:%'])).rows[0].n);
 assert.equal(unknown,0,'new reserved location references must be exact; old unreferenced dispatches remain unknown');
});
test('continuous online and assisted-sales fulfillment journey shares exact customer, order, SKU and warehouse evidence',async()=>{
 const suffix=continuousFixtureId,sku='E2E-'+suffix;
 const onlineContact='contact-online-'+suffix,manualContact='contact-manual-'+suffix;
 const onlineOrder='order-online-'+suffix,manualOrder='order-manual-'+suffix;
 const onlineLine='line-online-'+suffix,manualLine='line-manual-'+suffix;
 const onlineReservation='RSV-ON-'+suffix,manualReservation='RSV-MN-'+suffix;
 const onlineShipment='shipment-online-'+suffix,manualShipment='shipment-manual-'+suffix;
 const onlineReturn='return-online-'+suffix;
 await ensureSepidarProduct(sku,'تسمه صنعتی E2E','متر');
 await withTx(c=>createReceipt(c,{id:'receipt-e2e-'+suffix,receiptCode:'RC-E2E-'+suffix,warehouseName:'انبار E2E',receiptDate:'2027-01-01',...actor,
  items:[{itemId:'receipt-line-'+suffix,sku,title:'تسمه صنعتی E2E',unit:'متر',expectedQty:12,receivedQty:12}]}));
 const client=await database().connect();
 try{
  await client.query(`INSERT INTO crm.contacts(id,source_system,name,type,owner,price_list_id,grade_code,
    payment_profile_default_method,payment_profile_cash_discount_percent,payment_profile_credit_limit,payment_profile_credit_used,
    payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,payment_profile_active_checks_count,
    payment_profile_active_checks_amount,portal_account_enabled,portal_account_site_url,portal_account_username,portal_account_status,
    created_at_date,raw_date,updated_at)
   VALUES($1,'crm','مشتری آنلاین E2E','company','ci',NULL,'A','cash',0,0,0,0,0,0,0,0,false,'','', 'not_created',now()::text,now()::text,now()::text),
         ($2,'crm','مشتری حضوری E2E','company','ci',NULL,'A','cash',0,0,0,0,0,0,0,0,false,'','', 'not_created',now()::text,now()::text,now()::text)`,
   [onlineContact,manualContact]);
  for(const [id,number,contact,channel,line,qty] of [
   [onlineOrder,'ON-'+suffix,onlineContact,'website_sanatpish',onlineLine,'5'],
   [manualOrder,'MN-'+suffix,manualContact,'in_person',manualLine,'3'],
  ] as const){
   await client.query(`INSERT INTO crm.orders(id,order_number,source_system,channel,contact_id,customer_name,currency,subtotal,discount,tax_enabled,tax_percent,tax_amount,shipping_cost,payable_amount,payment_terms_summary,payment_method,financial_status,supply_status,shipping_status,status,price_locked,created_by,created_at,updated_at,revision)
    VALUES($1,$2,'crm',$3,$4,$5,'TOMAN',1000,0,false,0,0,0,1000,'ترکیبی','mixed','unpaid','pending_check','preparing','draft',true,'ci',now()::text,now()::text,0)`,[id,number,channel,contact,channel==='website_sanatpish'?'مشتری آنلاین E2E':'مشتری حضوری E2E']);
   await client.query(`INSERT INTO crm.orders_items(parent_id,position,id,sku,accounting_code,vitrin_code,brand,size,model,title,quantity,unit,unit_price,total_price,price_source,supplied_quantity,shipped_quantity,returned_quantity,supply_status)
    VALUES($1,0,$2,$3,'ACC-E2E','VT-E2E','صنعت پیش','E2E','E2E','تسمه صنعتی E2E',$4,'متر',200,$4::numeric*200,'sanatpish_catalog',0,0,0,'available')`,[id,line,sku,qty]);
  }
  await client.query(`UPDATE crm.orders SET status='confirmed' WHERE id=ANY($1::text[])`,[[onlineOrder,manualOrder]]);
  await client.query(`UPDATE crm.orders SET status='in_progress',supply_status='ready' WHERE id=ANY($1::text[])`,[[onlineOrder,manualOrder]]);
  await client.query(`INSERT INTO crm.shipments(id,code,order_id,order_number,contact_id,customer_name,method,shipping_cost,recipient_name,recipient_phone,delivery_address,status,is_partial,created_by,created_at,updated_at)
   VALUES($1,$2,$3,$4,$11,$5,'freight',0,'گیرنده آنلاین','09120000000','آدرس fixture','ready',true,'ci',now()::text,now()::text),
         ($6,$7,$8,$9,$12,$10,'in_person_pickup',0,'گیرنده حضوری','09120000001','تحویل حضوری fixture','ready',true,'ci',now()::text,now()::text)`,
   [onlineShipment,'SH-ON-'+suffix,onlineOrder,'ON-'+suffix,'مشتری آنلاین E2E',manualShipment,'SH-MN-'+suffix,manualOrder,'MN-'+suffix,'مشتری حضوری E2E',onlineContact,manualContact]);
  await client.query(`INSERT INTO crm.shipments_items(parent_id,position,order_item_id,sku,title,quantity)
   VALUES($1,0,$2,$3,'تسمه صنعتی E2E',2),($4,0,$5,$3,'تسمه صنعتی E2E',3)`,
   [onlineShipment,onlineLine,sku,manualShipment,manualLine]);
  await client.query(`UPDATE crm.orders SET shipping_status='partially_shipped' WHERE id=ANY($1::text[])`,[[onlineOrder,manualOrder]]);
 }finally{client.release();}
 const onReserve=await withTx(c=>createReservation(c,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:onlineReservation,sku,quantity:'5',orderId:onlineOrder,contactId:onlineContact,orderLineQuantity:'5',alreadySuppliedQuantity:'0',reservedByUserId:'warehouse-ci',reservedByName:'انبار آزمون'}));
 const mnReserve=await withTx(c=>createReservation(c,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:manualReservation,sku,quantity:'3',orderId:manualOrder,contactId:manualContact,orderLineQuantity:'3',alreadySuppliedQuantity:'0',reservedByUserId:'warehouse-ci',reservedByName:'انبار آزمون'}));
 assert.equal(onReserve.status,'active');assert.equal(mnReserve.status,'active');
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'4','12 received minus 8 reserved');
 await assert.rejects(withTx(c=>createReservation(c,{binding:CRM_NATIVE_INVENTORY_BINDING,reservationCode:'RSV-OVER-'+suffix,sku,quantity:'5'})),
  (e:any)=>e.code==='INSUFFICIENT_SELLABLE_STOCK');
 const onlineLines=await withTx(c=>readShipmentExitLines(c,onlineShipment,onlineOrder));
 const manualLines=await withTx(c=>readShipmentExitLines(c,manualShipment,manualOrder));
 assert.equal(onlineLines.length,1);assert.equal(manualLines.length,1);
 const onExit=await withTx(c=>createExitCheck(c,{id:'exit-on-'+suffix,checkCode:'EX-ON-'+suffix,orderId:onlineOrder,shipmentId:onlineShipment,passedLines:1,failedLines:0,...checker}));
 const mnExit=await withTx(c=>createExitCheck(c,{id:'exit-mn-'+suffix,checkCode:'EX-MN-'+suffix,orderId:manualOrder,shipmentId:manualShipment,passedLines:1,failedLines:0,...checker}));
 assert.equal(onExit.status,'passed');assert.equal(mnExit.status,'passed');
 assert.equal(await withTx(c=>latestExitCheckPassed(c,onlineShipment)),true);
 assert.equal(await withTx(c=>latestExitCheckPassed(c,manualShipment)),true);
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'4','exit authorization does not change physical stock or free reservations');
 const dispatchedOnline=await withTx(c=>dispatchShipment(c,{shipmentId:onlineShipment,actorUserId:'warehouse-ci',actorName:'انبار آزمون'}));
 const dispatchedManual=await withTx(c=>dispatchShipment(c,{shipmentId:manualShipment,actorUserId:'warehouse-ci',actorName:'انبار آزمون'}));
 assert.equal(dispatchedOnline.physicalDispatchCommitted,true);assert.equal(dispatchedManual.physicalDispatchCommitted,true);
 assert.equal(dispatchedOnline.deduplicated,false);assert.equal(dispatchedManual.deduplicated,false);
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'4','physical stock 7 less 3 still-reserved online units');
 const dispatchEvidence=await withTx(async c=>{
  const rows=(await c.query(`SELECT reference_id,quantity_delta::text,quantity_after::text FROM crm.inventory_stock_ledger
   WHERE source_binding=$1 AND sku=$2 AND event_type='ship' AND reference_type='shipment' AND reference_id=ANY($3::text[]) ORDER BY reference_id`,
   [CRM_NATIVE_INVENTORY_BINDING,sku,[onlineShipment+':'+sku,manualShipment+':'+sku]])).rows;
  const lines=(await c.query('SELECT id,shipped_quantity::text FROM crm.orders_items WHERE id=ANY($1::text[]) ORDER BY id',[[onlineLine,manualLine]])).rows;
  const reservations=(await c.query(`SELECT order_id,quantity_reserved::text,status FROM crm.inventory_reservations
   WHERE source_binding=$1 AND order_id=ANY($2::text[]) AND sku=$3 ORDER BY order_id`,[CRM_NATIVE_INVENTORY_BINDING,[onlineOrder,manualOrder],sku])).rows;
  return {rows,lines,reservations};
 });
 assert.equal(dispatchEvidence.rows.length,2,'one immutable physical debit per shipment/SKU');
 assert.deepEqual(dispatchEvidence.rows.map((x:any)=>x.quantity_delta).sort(),['-2','-3']);
 assert.deepEqual(dispatchEvidence.lines.map((x:any)=>x.shipped_quantity).sort(),['2','3']);
 assert.deepEqual(dispatchEvidence.reservations.map((x:any)=>[x.order_id,x.quantity_reserved,x.status]),
  [[manualOrder,'3','fulfilled'],[onlineOrder,'3','active']].sort((a:any,b:any)=>String(a[0]).localeCompare(String(b[0]))));
 const replayDispatch=await withTx(c=>dispatchShipment(c,{shipmentId:onlineShipment,actorUserId:'warehouse-ci',actorName:'انبار آزمون'}));
 assert.equal(replayDispatch.deduplicated,true);
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'4','replayed shipment cannot debit or release twice');
 const payment:any={id:'payment-'+suffix,orderId:onlineOrder,contactId:onlineContact,currency:'TOMAN',verificationStatus:'approved',method:'mixed',amount:700,
  legs:[{id:'cash-'+suffix,method:'cash',amount:400,status:'verified'},{id:'check-'+suffix,method:'check',amount:300,status:'pending',chequeNo:'CHQ-'+suffix}]};
 const cheque:any={id:'cheque-'+suffix,kind:'cheque',orderId:onlineOrder,contactId:onlineContact,currency:'TOMAN',amount:300,status:'pending',paymentId:payment.id,chequeNumber:'CHQ-'+suffix};
 const order:any={id:onlineOrder,contactId:onlineContact,payableAmount:1000,currency:'TOMAN'};
 const partial=orderFinancialEvidence(order,[payment],[],[cheque]);
 assert.equal(financialStatusFromEvidence(partial),'partially_paid');
 assert.equal(partial.verifiedPaidRials,4000);
 const partialCtx:any={order:{status:'in_progress',financialStatus:'partially_paid',supplyStatus:'ready',shippingStatus:'preparing',items:[{quantity:5,shippedQuantity:0}]},evidence:partial,hasActiveShipments:true};
 assert.throws(()=>assertExitAuthorized(partialCtx),(e:any)=>e instanceof OrderWorkflowError&&e.code==='FULFILLMENT_FINANCE_REQUIRED');
 const withCredit=orderFinancialEvidence(order,[payment],[{orderId:onlineOrder,status:'reserved',amount:600,currency:'TOMAN'} as any],[cheque]);
 assert.equal(financialStatusFromEvidence(withCredit),'credit_approved');
 assertExitAuthorized({...partialCtx,order:{...partialCtx.order,financialStatus:'credit_approved'},evidence:withCredit});
 payment.legs[0].amount=700;payment.legs[1].status='verified';cheque.status='cleared';
 const settled=orderFinancialEvidence(order,[payment],[],[cheque]);
 assert.equal(settled.verifiedPaidRials,10000);
 assert.equal(financialStatusFromEvidence(settled),'paid');
 assertExitAuthorized({...partialCtx,order:{...partialCtx.order,financialStatus:'paid'},evidence:settled});
 assert.equal(orderFinancialEvidence({...order,contactId:manualContact},[payment],[],[cheque]).verifiedPaidRials,0);
 assert.equal(orderFinancialEvidence({...order,id:manualOrder},[payment],[],[cheque]).verifiedPaidRials,0);
 await expectWarehouseError(withTx(c=>claimCustomerReturn(c,{returnId:onlineReturn,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor})),'RETURN_QUANTITY_EXCEEDED');
 const deliveredAt=new Date().toISOString();
 const delivery=await withTx(c=>recordShipmentDelivery(c,{shipmentId:onlineShipment,deliveryId:'delivery-'+suffix,proofReference:'POD-'+suffix,deliveredAt,items:[{sku,quantity:1}],...actor}));
 assert.equal(delivery.status,'in_transit');assert.equal(delivery.deduplicated,false);assert.equal(delivery.shipmentFullyDelivered,false);assert.equal(delivery.orderFullyDelivered,false);
 const deliveryReplay=await withTx(c=>recordShipmentDelivery(c,{shipmentId:onlineShipment,deliveryId:'delivery-'+suffix,proofReference:'POD-'+suffix,deliveredAt,items:[{sku,quantity:1}],...actor}));
 assert.equal(deliveryReplay.deduplicated,true);
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'4','delivery evidence must not debit physical stock a second time');
 await expectWarehouseError(withTx(c=>recordShipmentDelivery(c,{shipmentId:onlineShipment,deliveryId:'delivery-over-'+suffix,proofReference:'POD-OVER-'+suffix,deliveredAt,items:[{sku,quantity:2}],...actor})),'DELIVERY_QUANTITY_EXCEEDS_DISPATCH');
 await expectWarehouseError(withTx(c=>recordShipmentDelivery(c,{shipmentId:onlineShipment,deliveryId:'delivery-future-'+suffix,proofReference:'POD-FUTURE-'+suffix,deliveredAt:new Date(Date.now()+10*60_000).toISOString(),items:[{sku,quantity:1}],...actor})),'DELIVERY_DATE_INVALID');
 const concurrentClaims=await Promise.allSettled([
  withTx(c=>claimCustomerReturn(c,{returnId:'return-race-a-'+suffix,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor})),
  withTx(c=>claimCustomerReturn(c,{returnId:'return-race-b-'+suffix,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor}))
 ]);
 assert.equal(concurrentClaims.filter(x=>x.status==='fulfilled').length,1,'SKU transaction lock must admit exactly one competing claim');
 const winningClaim=concurrentClaims.find(x=>x.status==='fulfilled') as PromiseFulfilledResult<any>;
 await withTx(c=>releaseCustomerReturnClaim(c,{returnId:winningClaim.value.returnId,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor,reason:'آزادسازی fixture رقابتی'}));
 const claim=await withTx(c=>claimCustomerReturn(c,{returnId:onlineReturn,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor}));
 assert.equal(claim.claimed,true);
 const returned=await withTx(c=>receiveCustomerReturn(c,{returnId:onlineReturn,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor}));
 const replay=await withTx(c=>receiveCustomerReturn(c,{returnId:onlineReturn,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor}));
 assert.equal(returned.items[0].deduplicated,false);assert.equal(replay.items[0].deduplicated,true);
 await expectWarehouseError(withTx(c=>receiveCustomerReturn(c,{returnId:onlineReturn,orderId:onlineOrder,contactId:manualContact,items:[{sku,quantity:1}],...actor})),'RETURN_RECEIPT_CONFLICT');
 await expectWarehouseError(withTx(c=>claimCustomerReturn(c,{returnId:'return-after-'+suffix,orderId:onlineOrder,contactId:onlineContact,items:[{sku,quantity:1}],...actor})),'RETURN_QUANTITY_EXCEEDED');
 const holds=await withTx(c=>listQuarantineHolds(c));
 assert.ok(holds.some((h:any)=>h.id===returned.items[0].quarantineId&&h.status==='active'));
 const report=await withTx(async c=>{
  const orders=(await c.query('SELECT channel,count(*)::int AS n FROM crm.orders WHERE id=ANY($1::text[]) GROUP BY channel ORDER BY channel',[[onlineOrder,manualOrder]])).rows;
  const shipments=(await c.query('SELECT count(*)::int AS n FROM crm.shipments WHERE id=ANY($1::text[])',[[onlineShipment,manualShipment]])).rows[0].n;
  const exits=(await c.query("SELECT count(*)::int AS n FROM crm.warehouse_exit_checks WHERE shipment_id=ANY($1::text[]) AND status='passed'",[[onlineShipment,manualShipment]])).rows[0].n;
  const ledger=(await c.query('SELECT COALESCE(SUM(quantity_delta),0)::text AS physical, COALESCE(SUM(quantity_delta) FILTER (WHERE event_type=\'ship\'),0)::text AS shipped, COALESCE(SUM(quantity_delta) FILTER (WHERE event_type=\'return\' AND reference_type=\'customer_return\'),0)::text AS returned FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND sku=$2',[CRM_NATIVE_INVENTORY_BINDING,sku])).rows[0];
  const delivered=(await c.query(`SELECT COALESCE(SUM((note::jsonb->>'deliveredQuantity')::numeric),0)::text AS n FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND event_type='count' AND reference_type='shipment_delivery' AND note::jsonb->>'orderId'=$2`,[CRM_NATIVE_INVENTORY_BINDING,onlineOrder])).rows[0].n;
  const reservations=(await c.query(`SELECT COALESCE(SUM(quantity_reserved) FILTER (WHERE status='active'),0)::text AS active,
    COALESCE(SUM(quantity_reserved) FILTER (WHERE status='active' AND note LIKE 'quarantine:v2:%'),0)::text AS quarantine
    FROM crm.inventory_reservations WHERE source_binding=$1 AND sku=$2`,[CRM_NATIVE_INVENTORY_BINDING,sku])).rows[0];
  const source=(await c.query(`SELECT c.generation::text AS generation,s.last_success_at FROM crm.sepidyar_v1_sync_config c
    JOIN crm.sepidyar_v1_sync_resource_state s ON s.source_binding=c.source_binding AND s.resource='products' AND s.generation=c.generation
    WHERE c.id=1 AND c.source_binding=$1`,[sepidarTestBinding])).rows[0];
  const product=(await c.query(`SELECT generation::text AS generation,read_at FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND code=$2 ORDER BY external_id LIMIT 1`,[sepidarTestBinding,sku])).rows[0];
  return {orders,shipments,passedExits:exits,physical:ledger.physical,shipped:ledger.shipped,returned:ledger.returned,delivered,
    activeReserved:reservations.active,quarantined:reservations.quarantine,sourceGeneration:source?.generation,sourceLastSuccessAt:source?.last_success_at,
    productGeneration:product?.generation,productReadAt:product?.read_at};
 });
 assert.equal(report.orders.reduce((n:any,r:any)=>n+r.n,0),2);
 assert.equal(report.shipments,2);assert.equal(report.passedExits,2);assert.equal(report.shipped,'-5');assert.equal(report.returned,'1');assert.equal(report.physical,'8','12 received - 2 online shipped - 3 assisted shipped + 1 returned');assert.equal(report.delivered,'1','delivery proof is independently measured from dispatch and returns');
 assert.equal(report.activeReserved,'4');assert.equal(report.quarantined,'1');
 assert.equal(report.sourceGeneration,'1');assert.ok(report.sourceLastSuccessAt);assert.equal(report.productGeneration,'1');assert.ok(report.productReadAt);
 assert.equal(await withTx(c=>sellableStock(c,CRM_NATIVE_INVENTORY_BINDING,sku)),'4','3 unshipped online units remain reserved and 1 returned unit remains quarantined');
});


test('isolated Sepidyar proforma portal API enforces customer ownership through view and revision decision',async()=>{
 const suffix=continuousFixtureId,binding=sepidarTestBinding;
 const contactA='contact-online-'+suffix,contactB='contact-manual-'+suffix;
 const customerA='crm:portal-a-'+suffix,customerB='crm:portal-b-'+suffix;
 const docA=String(77000000+parseInt(suffix,16)),docB=String(78000000+parseInt(suffix,16));
 const isolatedDataDir=mkdtempSync(join(tmpdir(),'crm-proforma-portal-e2e-'));
 process.env.CRM_TEST_MODE='true';process.env.CRM_DATA_DIR=isolatedDataDir;process.env.CRM_RUNTIME_BACKEND='json';
 const [{app},{crmRepo},{generateApiKey}]=await Promise.all([
  import('../server.ts'),import('../server/db.ts'),import('../server/security.ts')
 ]);
 const apiKey=generateApiKey('sp_live');
 crmRepo.update((db:any)=>{
  db.contacts=[
   {id:contactA,name:'مشتری آنلاین E2E',type:'company',owner:'ci',portalAccount:{enabled:true,status:'active',portalUserId:customerA,siteUrl:'',username:''},isArchived:false},
   {id:contactB,name:'مشتری حضوری E2E',type:'company',owner:'ci',portalAccount:{enabled:true,status:'active',portalUserId:customerB,siteUrl:'',username:''},isArchived:false},
  ];
  db.websiteIntegration.apiKeys=[{id:'portal-e2e-'+suffix,name:'portal e2e',preview:apiKey.preview,hash:apiKey.hash,scopes:['portal:read'],createdAt:new Date().toISOString(),isActive:true}];
 });
 await withTx(async client=>{
  await client.query("UPDATE crm.sepidyar_v1_sync_config SET resources=ARRAY['products','quotations']::text[],enabled=true,state='ok',generation=1 WHERE id=1 AND source_binding=$1",[binding]);
  await client.query(`INSERT INTO crm.sepidyar_v1_sync_resource_state(source_binding,resource,generation,state,last_success_at)
   VALUES($1,'quotations',1,'ok',now()) ON CONFLICT(source_binding,resource) DO UPDATE SET generation=1,state='ok',last_success_at=now()`,[binding]);
  for(const [contactId,partyRef] of [[contactA,'1101'],[contactB,'1102']] as const){
   await client.query(`INSERT INTO crm.contacts(id,source_system,external_id,name,type,owner,price_list_id,grade_code,
    payment_profile_default_method,payment_profile_cash_discount_percent,payment_profile_credit_limit,payment_profile_credit_used,
    payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,payment_profile_active_checks_count,
    payment_profile_active_checks_amount,portal_account_enabled,portal_account_site_url,portal_account_username,portal_account_status,
    created_at_date,raw_date,updated_at)
    VALUES($1,'crm',$2,'مشتری آزمون','company','ci',NULL,'A','cash',0,0,0,0,0,0,0,0,false,'','','not_created',now()::text,now()::text,now()::text)
    ON CONFLICT(id) DO NOTHING`,[contactId,'crm-e2e:'+partyRef]);
   await client.query(`INSERT INTO crm.sepidar_customer_links(source_binding,contact_id,source_customer_id,accounting_code,generation,approved_by)
    VALUES($1,$2,$3,$4,1,'ci') ON CONFLICT(source_binding,contact_id) DO UPDATE SET source_customer_id=EXCLUDED.source_customer_id,accounting_code=EXCLUDED.accounting_code,generation=1`,
    [binding,contactId,partyRef,'ACC-'+partyRef]);
  }
  await client.query(`INSERT INTO crm.sepidyar_v1_sales_documents(source_binding,resource,external_id,customer_party_ref,customer_name,document_number,document_date,expiration_date,currency_ref,price,net_price,closed,generation,read_at)
   VALUES($1,'quotations',$2,1101,'مشتری آنلاین E2E',$3,'2027-01-01','2027-01-05',1,1000,1000,false,1,now()),
         ($1,'quotations',$4,1102,'مشتری حضوری E2E',$5,'2026-12-28','2026-12-30',1,2000,2000,false,1,now())
   ON CONFLICT(source_binding,resource,external_id) DO UPDATE SET read_at=now()`,
   [binding,docA,'PF-'+docA,docB,'PF-'+docB]);
  await client.query(`INSERT INTO crm.sepidyar_v1_sales_document_items(source_binding,resource,document_external_id,external_id,item_ref,quantity,fee,unit_title,item_code,item_title,generation,read_at)
   VALUES($1,'quotations',$2,1,9001,5,200,'متر',$4,'تسمه صنعتی E2E',1,now()),
         ($1,'quotations',$3,2,9001,10,200,'متر',$4,'تسمه صنعتی E2E',1,now())
   ON CONFLICT(source_binding,resource,document_external_id,external_id) DO NOTHING`,[binding,docA,docB,'E2E-'+suffix]);
  await client.query(`INSERT INTO crm.sepidyar_v1_proforma_delivery(source_binding,external_document_id,contact_id,source_fingerprint,status,sent_at)
   VALUES($1,$2,$3,'fixture-online-v1','sent',now()),
         ($1,$4,$5,'fixture-manual-v1','sent',now()-interval '2 days')
   ON CONFLICT(source_binding,external_document_id) DO UPDATE SET contact_id=EXCLUDED.contact_id,status='sent',sent_at=EXCLUDED.sent_at,source_fingerprint=EXCLUDED.source_fingerprint`,
   [binding,docA,contactA,docB,contactB]);
 });
 const server=app.listen(0,'127.0.0.1');
 try{
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const base='http://127.0.0.1:'+address.port,headers={'x-api-key':apiKey.plaintext,'content-type':'application/json'};
  const list=await fetch(base+'/api/v1/portal/customer/'+encodeURIComponent(customerA)+'/sepidar-proformas',{headers});
  assert.equal(list.status,200);
  const listed:any=await list.json();
  assert.equal(listed.data.records.length,1);
  assert.equal(listed.data.records[0].externalDocumentId,docA);
  assert.equal(listed.data.records[0].items[0].code,'E2E-'+suffix);
  const foreign=await fetch(base+'/api/v1/portal/customer/'+encodeURIComponent(customerB)+'/sepidar-proformas/'+docA+'/viewed',{method:'POST',headers,body:'{}'});
  assert.equal(foreign.status,404,'a different portal owner cannot view the first customer document');
  const viewed=await fetch(base+'/api/v1/portal/customer/'+encodeURIComponent(customerA)+'/sepidar-proformas/'+docA+'/viewed',{method:'POST',headers,body:'{}'});
  assert.equal(viewed.status,200);
  assert.equal((await viewed.json() as any).data.status,'viewed');
  const viewedReplay=await fetch(base+'/api/v1/portal/customer/'+encodeURIComponent(customerA)+'/sepidar-proformas/'+docA+'/viewed',{method:'POST',headers,body:'{}'});
  assert.equal(viewedReplay.status,200);
  assert.equal((await viewedReplay.json() as any).data.deduplicated,true);
  const decision=await fetch(base+'/api/v1/portal/customer/'+encodeURIComponent(customerA)+'/sepidar-proformas/'+docA+'/action',{method:'POST',headers,body:JSON.stringify({action:'revise',note:'لطفاً مقدار و واحد بازبینی شود.'})});
  assert.equal(decision.status,200);
  assert.equal((await decision.json() as any).data.status,'revision_requested');
  const replay=await fetch(base+'/api/v1/portal/customer/'+encodeURIComponent(customerA)+'/sepidar-proformas/'+docA+'/action',{method:'POST',headers,body:JSON.stringify({action:'revise',note:'لطفاً مقدار و واحد بازبینی شود.'})});
  assert.equal(replay.status,200);
  assert.equal((await replay.json() as any).data.deduplicated,true);
  const expired=await fetch(base+'/api/v1/portal/customer/'+encodeURIComponent(customerB)+'/sepidar-proformas/'+docB+'/action',{method:'POST',headers,body:JSON.stringify({action:'approve'})});
  assert.equal(expired.status,409);
  assert.equal((await expired.json() as any).code,'SEPIDAR_PROFORMA_EXPIRED');
  const invoiceA=String(88000000+parseInt(suffix,16));
  const holdA='osc-owner-a-'+suffix,holdB='osc-owner-b-'+suffix;
  await withTx(async client=>{
   await client.query(`INSERT INTO crm.sepidyar_v1_sales_documents(source_binding,resource,external_id,customer_party_ref,customer_name,document_number,document_date,currency_ref,price,net_price,fiscal_year_ref,closed,generation,read_at)
    VALUES($1,'invoices',$2,1101,'مشتری آنلاین E2E',$3,'2027-01-01',1,5000,5000,1405,true,1,now())`,
    [binding,invoiceA,'INV-'+invoiceA]);
   await client.query(`INSERT INTO crm.sepidyar_v1_sales_document_items(source_binding,resource,document_external_id,external_id,item_ref,stock_ref,quantity,fee,unit_title,item_code,item_title,generation,read_at)
    VALUES($1,'invoices',$2,1,9001,9002,5,1000,'متر',$3,'تسمه صنعتی E2E',1,now())`,
    [binding,invoiceA,'E2E-'+suffix]);
   for(const [id,contact,code] of [[holdA,contactA,'HOLD-A-'+suffix],[holdB,contactB,'HOLD-B-'+suffix]] as const){
    await client.query(`INSERT INTO crm.official_stock_commitments(id,source_binding,reservation_code,origin_type,origin_id,contact_id,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title,quantity,status,expires_at)
     VALUES($1,$2,$3,'warehouse_hold',$4,$5,'9001','9002','1405','','متر',3,'active',now()+interval '1 hour')`,
     [id,binding,code,'order-'+id,contact]);
   }
  });
  const ownerAResult=await withTx(client=>linkOfficialStockCommitmentToInvoice(client,{binding,id:holdA,invoiceExternalId:invoiceA,reason:'تطبیق fixture مالک A با فاکتور رسمی',actorUserId:'reviewer-a'}));
  assert.equal(ownerAResult.linked_document_external_id,invoiceA);
  await assert.rejects(withTx(client=>linkOfficialStockCommitmentToInvoice(client,{binding,id:holdB,invoiceExternalId:invoiceA,reason:'تلاش تطبیق fixture مالک B',actorUserId:'reviewer-b'})),
   (error:any)=>error instanceof OfficialCommitmentError&&error.code==='INVOICE_CUSTOMER_MISMATCH');
  const ownerHolds=await withTx(async client=>(await client.query("SELECT id,linked_document_external_id,status,quantity::text FROM crm.official_stock_commitments WHERE id=ANY($1::text[]) ORDER BY id",[[holdA,holdB]])).rows);
  assert.equal(ownerHolds.find((row:any)=>row.id===holdA)?.linked_document_external_id,invoiceA);
  assert.equal(ownerHolds.find((row:any)=>row.id===holdB)?.linked_document_external_id,null);
  assert.equal(ownerHolds.every((row:any)=>row.status==='active'&&Number(row.quantity)===3),true);
  const state=await withTx(async client=>{
   const delivery=(await client.query('SELECT external_document_id,status,customer_action FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=ANY($2::bigint[]) ORDER BY external_document_id',[binding,[docA,docB]])).rows;
   const events=(await client.query('SELECT event_type,count(*)::int AS n FROM crm.sepidyar_v1_proforma_delivery_events WHERE source_binding=$1 AND external_document_id=$2 GROUP BY event_type ORDER BY event_type',[binding,docA])).rows;
   return {delivery,events};
  });
  assert.equal(state.delivery.find((x:any)=>String(x.external_document_id)===docA)?.status,'revision_requested');
  assert.equal(state.delivery.find((x:any)=>String(x.external_document_id)===docB)?.status,'sent');
  assert.deepEqual(state.events,[{event_type:'revision_requested',n:1},{event_type:'viewed',n:1}]);
 }finally{
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  rmSync(isolatedDataDir,{recursive:true,force:true});
 }
});
