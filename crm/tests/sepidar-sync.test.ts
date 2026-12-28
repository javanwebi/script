import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync} from 'node:crypto';
import {createSepidarSyncWorker, type SepidarSnapshot} from '../server/sepidarSync.ts';
import {SEPIDAR_SELECTION_LIMIT,isSepidarV101Resource} from '../server/sepidarV101Customer.ts';

const {publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const env = {
  CRM_SEPIDAR_CUSTOMER_PROTOCOL: 'v101',
  CRM_SEPIDAR_V101_ORIGIN: 'https://sepidar.example.test',
  CRM_SEPIDAR_V101_INTEGRATION_ID: '1001',
  CRM_SEPIDAR_V101_AUTH_SCHEME: 'bearer',
  CRM_SEPIDAR_V101_PUBLIC_KEY_PEM: publicKey.export({type: 'spki', format: 'pem'}).toString(),
  CRM_SEPIDAR_V101_RESOURCES_PREVIEW: '1',
};
const credentials = {loginToken: 'aaa.bbb.ccc'};
const json = (value: unknown, status=200) =>
  new Response(JSON.stringify(value), {status, headers: {'content-type': 'application/json'}});

test('GET polling reads updates, preserves last good snapshot and coalesces overlapping cycles', async () => {
  let quantity=3, fail=false, auth=true;
  const requests: string[]=[];
  const snapshots: SepidarSnapshot[]=[];
  const request: typeof fetch = async (input, init) => {
    assert.equal(init?.method,'GET');
    const url = new URL(String(input));
    assert.equal(url.origin,'https://sepidar.example.test');
    requests.push(url.pathname);
    if(url.pathname==='/api/General/GenerationVersion') return json({GenerationVersion:'101', LockNumber:'fixture'});
    if(url.pathname==='/api/IsAuthorized') return json(auth);
    if(url.pathname==='/api/Items/Inventories/') return fail ? json({},502) : json([{ItemRef:1,StockeRef:2,TracingRef:null,Quantity:quantity}]);
    throw Error('unexpected path');
  };
  const worker=createSepidarSyncWorker({
    connection: async()=>({env, credentials, resources:['stock']}),
    sink: {commit:async snapshot=>{ snapshots.push(snapshot); }},
    request,
  });
  const first=worker.runOnce();
  assert.equal(first,worker.runOnce());
  assert.equal((await first).status,'ok');
  assert.deepEqual(snapshots[0].rows,[{itemId:1,warehouseId:2,tracingId:null,quantity:3}]);
  assert.deepEqual(requests,['/api/General/GenerationVersion','/api/IsAuthorized','/api/Items/Inventories/']);
  quantity=9;
  assert.equal((await worker.runOnce()).status,'ok');
  assert.deepEqual(snapshots[1].rows,[{itemId:1,warehouseId:2,tracingId:null,quantity:9}]);
  fail=true;
  assert.equal((await worker.runOnce()).status,'failed');
  assert.equal(snapshots.length,2);
  auth=false;
  assert.equal((await worker.runOnce()).status,'authorization_required');
  assert.equal(snapshots.length,2);
});

test('polling projects changed customer credit, catalog prices, stock, warehouses and sales documents using GET only', async () => {
  const selected = ['customers','products','prices','warehouses','stock','proformas','invoices'] as const;
  let revision = 0;
  let failInvoices = false;
  const requests: Array<{path:string;method:string}> = [];
  const snapshots: SepidarSnapshot[] = [];
  const dynamicEnv = {...env, CRM_SEPIDAR_V101_BATCH_READ:'1'};
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = String(init?.method || 'GET').toUpperCase();
    requests.push({path:url.pathname, method});
    assert.equal(url.origin, 'https://sepidar.example.test');
    if (url.pathname === '/api/General/GenerationVersion') return json({GenerationVersion:'101', LockNumber:'fixture'});
    if (url.pathname === '/api/IsAuthorized') return json(true);
    if (url.pathname === '/api/Customers') return json([{CustomerID:11,Code:'C-11',Title:'مشتری',CustomerType:2,GroupingRef:3,Remainder:100+revision,CreditRemainder:900-revision}]);
    if (url.pathname === '/api/Items') return json([{ItemID:21,Code:'SKU-21',Title:'قطعه',UnitID:1,IsActive:true}]);
    if (url.pathname === '/api/PriceNoteItems') return json([{PriceNoteItemID:31,ItemRef:21,UnitRef:1,SaleTypeRef:2,CustomerGroupingRef:3,TracingRef:null,Fee:500+revision}]);
    if (url.pathname === '/api/Stocks') return json([{StockID:41,Code:'W-41',Title:'انبار',IsActive:true}]);
    if (url.pathname === '/api/Items/Inventories/') return json([{ItemRef:21,StockeRef:41,TracingRef:null,Quantity:7+revision}]);
    if (url.pathname === '/api/Quotations') return json([{ID:51,Number:61,Date:'2026-12-19',CustomerRef:11,CurrencyRef:1,Price:500+revision,NetPrice:600+revision}]);
    if (url.pathname === '/api/invoices/') return failInvoices ? json({},502) : json([{InvoiceID:71,Number:81,Date:'2026-12-19',CustomerRef:11,CurrencyRef:1,Price:500+revision,NetPrice:600+revision}]);
    throw new Error(`unexpected documented Sepidar path: ${url.pathname}`);
  };
  const worker = createSepidarSyncWorker({
    connection: async()=>({env:dynamicEnv,credentials,resources:[...selected]}),
    sink:{commit:async snapshot=>{snapshots.push(snapshot);}},
    request,
  });
  assert.equal((await worker.runOnce()).status,'ok');
  const first = new Map(snapshots.map(snapshot=>[snapshot.resource,snapshot]));
  assert.deepEqual(first.get('customers')?.rows,[{customerId:'11',code:'C-11',title:'مشتری',type:'company',customerGroupId:3,remainder:100,creditRemainder:900}]);
  assert.deepEqual(first.get('prices')?.rows,[{priceId:31,itemId:21,unitId:1,saleTypeId:2,customerGroupId:3,tracingId:null,fee:500}]);
  assert.deepEqual(first.get('stock')?.rows,[{itemId:21,warehouseId:41,tracingId:null,quantity:7}]);
  assert.equal(first.get('proformas')?.rows[0].documentId,51);
  assert.equal(first.get('invoices')?.rows[0].documentId,71);
  assert.ok([...first.values()].every(snapshot=>snapshot.sourceBinding===first.get('stock')?.sourceBinding));

  revision = 1;
  assert.equal((await worker.runOnce()).status,'ok');
  const second = new Map(snapshots.slice(selected.length).map(snapshot=>[snapshot.resource,snapshot]));
  assert.equal(second.get('customers')?.rows[0].remainder,101);
  assert.equal(second.get('customers')?.rows[0].creditRemainder,899);
  assert.equal(second.get('prices')?.rows[0].fee,501);
  assert.equal(second.get('stock')?.rows[0].quantity,8);
  assert.equal(second.get('invoices')?.rows[0].amount,501);
  const committedInvoices = snapshots.filter(snapshot=>snapshot.resource==='invoices').length;

  revision = 2;
  failInvoices = true;
  assert.equal((await worker.runOnce()).status,'partial');
  assert.equal(snapshots.filter(snapshot=>snapshot.resource==='invoices').length,committedInvoices,
    'an unavailable/invalid invoice response must preserve its last committed snapshot');
  assert.equal(snapshots.at(-1)?.resource,'proformas', 'a failed later resource must not undo completed resource reads');
  assert.ok(requests.length>0 && requests.every(item=>item.method==='GET'), 'Sepidar must never receive a mutation request');
});

test('rejects aggressive intervals',()=>{
  assert.throws(()=>createSepidarSyncWorker({
    intervalMs:1000, connection:async()=>({env,credentials,resources:['stock']}),
    sink:{commit:async()=>{}},
  }), /SEPIDAR_SYNC_INTERVAL_INVALID/);
});


test('V101 selection allowlist includes all 13 declared source resources',()=>{
 const resources=['customers','products','prices','warehouses','stock','proformas','invoices',
  'units','properties','customerGroups','saleTypes','currencies','administrativeDivisions'];
 assert.equal(SEPIDAR_SELECTION_LIMIT,13);
 assert.ok(resources.every(isSepidarV101Resource));
 assert.equal(resources.length,SEPIDAR_SELECTION_LIMIT);
});
