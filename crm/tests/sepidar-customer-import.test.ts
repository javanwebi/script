import { previewSepidarV101Resource } from '../server/sepidarV101Customer.ts';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySepidarCustomerPlan, assertSepidarCustomerAction, collectSepidarCustomers, planSepidarCustomers, sepidarCustomerFeaturePolicy } from '../server/sepidarCustomerImport.ts';
const env = { CRM_SEPIDAR_GET_TEST:'1', CRM_SEPIDAR_GET_TEST_URL:'https://example.test/health', CRM_SEPIDAR_API_KEY_HEADER:'X-API-Key',
 CRM_SEPIDAR_LOGIN_TOKEN_HEADER:'Authorization', CRM_SEPIDAR_LOGIN_TOKEN_SCHEME:'bearer',
 CRM_SEPIDAR_SAMPLE_READS_JSON:'{"customers":{"path":"/fixture-customers?limit=2","listPath":"items","identityField":"id"}}',
 CRM_SEPIDAR_TENANT:'industry-pish-test', CRM_SEPIDAR_CUSTOMER_CODE_FIELD:'code', CRM_SEPIDAR_CUSTOMER_NAME_FIELD:'label',
 CRM_SEPIDAR_CUSTOMER_TYPE_FIELD:'kind', CRM_SEPIDAR_CUSTOMER_PERSON_VALUE:'1', CRM_SEPIDAR_CUSTOMER_COMPANY_VALUE:'2' };
const actor={id:'staff:test',fullName:'Test admin'};
test('reads credentials using GET and persists a confirmed batch in the actual CRM table shape without duplicates',async()=>{
 const creds={apiKey:'mock-key',loginToken:'mock-token'};
 const collect=(items: object[])=>collectSepidarCustomers(creds,env,async(url,init)=>{
   assert.equal(url,'https://example.test/fixture-customers?limit=2');assert.equal(init?.method,'GET');
   assert.equal(init?.body,undefined);assert.equal(new Headers(init?.headers).get('authorization'),'Bearer mock-token');
   return Response.json({items});
 });
 const rows=await collect([{id:1,code:'0007',label:'Fixture Co.',kind:2}]);
 assert.deepEqual(rows,[{externalId:'sepidar:industry-pish-test:1',accountingCode:'0007',name:'Fixture Co.',type:'company'}]);
 await assert.rejects(collect([{id:1,code:'0007',label:'Fixture Co.',kind:2},{id:2,code:'0007',label:'Other Co.',kind:2}]),/MAPPING_INVALID/);
 const sql=readFileSync(new URL('../database/migrations/0001_crm_relational_foundation.sql',import.meta.url),'utf8');
 const database=new PGlite();
 try {
  await database.exec('CREATE SCHEMA crm;'+['contacts','schema_metadata','audit_logs'].map(table=>{
   const begin=sql.indexOf('CREATE TABLE crm."'+table+'" (');assert.ok(begin>=0);return sql.slice(begin,sql.indexOf('\n);',begin)+3);
  }).join('\n'));
  await database.query("INSERT INTO crm.schema_metadata(id,schema_version,supabase_compatible,updated_at) VALUES(1,'test',true,'initial')");
  const p=await planSepidarCustomers(database,rows);
  assert.equal(p.plan[0].action,'create');
  assert.equal((await database.query('SELECT id FROM crm.contacts')).rows.length,0);
  await assert.rejects(database.transaction(tx=>applySepidarCustomerPlan(tx,[{...rows[0],name:'Changed'}],p.digest,actor)),/PREVIEW_CHANGED/);
  assert.deepEqual(await database.transaction(tx=>applySepidarCustomerPlan(tx,rows,p.digest,actor)),{created:1,existing:0});
  assert.deepEqual((await database.query('SELECT name,type,accounting_code,portal_account_status FROM crm.contacts')).rows,
    [{name:'Fixture Co.',type:'company',accounting_code:'0007',portal_account_status:'not_created'}]);
  const rerun=await planSepidarCustomers(database,rows);
  assert.equal(rerun.plan[0].action,'existing');
  assert.deepEqual(await database.transaction(tx=>applySepidarCustomerPlan(tx,rows,rerun.digest,actor)),{created:0,existing:1});
  const conflictRows=[{...rows[0],externalId:'sepidar:other-test:1'}];
  const conflict=await planSepidarCustomers(database,conflictRows);
  assert.equal(conflict.plan[0].action,'conflict');
  await assert.rejects(database.transaction(tx=>applySepidarCustomerPlan(tx,conflictRows,conflict.digest,actor)),/REQUIRES_REVIEW/);
  assert.equal((await database.query('SELECT id FROM crm.contacts')).rows.length,1);
 } finally {await database.close();}
});

test('the single live CRM can enable read-only preview, but never persistence',()=>{
 const prod={CRM_RUNTIME_BACKEND:'postgres',DATA_BACKEND:'postgres',DATABASE_SCHEMA:'adopted',DATABASE_ENV:'production',NODE_ENV:'production'};
 assert.deepEqual(sepidarCustomerFeaturePolicy(prod),{allowPreview:false,allowApply:false});
 const policy=sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_SEPIDAR_CUSTOMER_IMPORT:'1'});
 assert.deepEqual(policy,{allowPreview:true,allowApply:false});
 assert.doesNotThrow(()=>assertSepidarCustomerAction(policy,'preview'));
 assert.throws(()=>assertSepidarCustomerAction(policy,'apply'),/SEPIDAR_CUSTOMER_READ_ONLY/);
 assert.equal(sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_PREVIEW_MODE:'1'}).allowPreview,false);
 assert.equal(sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',DATA_BACKEND:'json'}).allowPreview,false);
 assert.deepEqual(sepidarCustomerFeaturePolicy({...prod,DATABASE_ENV:'test',NODE_ENV:'test',CRM_SEPIDAR_CUSTOMER_IMPORT:'1'}),{allowPreview:true,allowApply:true});
});

test('v101 one-customer request uses registered device GET contract and never refreshes an invalid token',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),CRM_SEPIDAR_TENANT:'device-a'};
 const nonces=new Set<string>(); let calls=0;
 const mock:typeof fetch=async(url,init)=>{
   calls++; assert.equal(String(url),'https://example.test/api/Customers/123');
   assert.equal(init?.method,'GET');assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');
   const h=new Headers(init?.headers);assert.equal(h.get('GenerationVersion'),'101');assert.equal(h.get('IntegrationID'),'7');
   assert.equal(h.get('Authorization'),'abc.def.ghi');assert.equal(h.get('X-API-Key'),null);
   const nonce=h.get('ArbitraryCode')!;assert.match(nonce,/^[a-f0-9-]{36}$/);assert.ok(!nonces.has(nonce));nonces.add(nonce);
   assert.equal(Buffer.from(h.get('EncArbitraryCode')!,'base64').length,256);
   return calls===1?Response.json({CustomerID:123,Code:'0012',Title:'Fixture Co.',CustomerType:2,NationalID:'not returned'}):new Response(null,{status:401});
 };
 const input={customerId:'123',loginToken:'abc.def.ghi',apiKey:'ignored'};
 assert.deepEqual(await collectSepidarCustomers(input,cfg,mock),[{externalId:'sepidar:device-a:123',accountingCode:'0012',name:'Fixture Co.',type:'company'}]);
 await assert.rejects(collectSepidarCustomers(input,cfg,mock),/TOKEN_OR_ACCESS_REJECTED/);
 await assert.rejects(collectSepidarCustomers({...input,customerId:'../login'},cfg,mock),/CUSTOMER_ID_REQUIRED/);
 assert.equal(calls,2);
});

test('v101 list is opt-in, uses the documented GET collection, rejects duplicate IDs/codes and strips personal fields',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),CRM_SEPIDAR_TENANT:'device-a'};
 const input={batch:true,loginToken:'abc.def.ghi'};
 let calls=0;
 const read=(rows:object[]):typeof fetch=>async(url,init)=>{
   calls++;assert.equal(String(url),'https://example.test/api/Customers');assert.equal(init?.method,'GET');
   assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');return Response.json(rows);
 };
 const rows=[{CustomerID:22,Code:'0002',Title:'Fixture B',CustomerType:2,NationalID:'not copied'},
  {CustomerID:11,Code:'0001',Title:'Fixture A',CustomerType:1,Addresses:['not copied']}];
 await assert.rejects(collectSepidarCustomers(input,cfg,read(rows)),/BATCH_DISABLED/);assert.equal(calls,0);
 const on={...cfg,CRM_SEPIDAR_V101_BATCH_READ:'1'};
 assert.deepEqual(await collectSepidarCustomers(input,on,read(rows)),[
   {externalId:'sepidar:device-a:11',accountingCode:'0001',name:'Fixture A',type:'person'},
   {externalId:'sepidar:device-a:22',accountingCode:'0002',name:'Fixture B',type:'company'}]);
 await assert.rejects(collectSepidarCustomers(input,on,read([...rows,{...rows[0],CustomerID:33}])),/MAPPING_INVALID/);
 await assert.rejects(collectSepidarCustomers(input,on,read(Array.from({length:1001},(_,i)=>({...rows[0],CustomerID:i+1,Code:String(i+1)})))),/BATCH_TOO_LARGE/);
 assert.equal(calls,3);
});

test('v101 product, price, warehouse, stock and sales resources use exact documented GET paths and safe projections',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),
  CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
 const scenarios=[
   ['products','/api/Items',{ItemID:1,Code:'P1',Title:'Belt',UnitID:1,IsActive:true,Thumbnail:'private'}],
   ['prices','/api/PriceNoteItems',{PriceNoteItemID:1,ItemRef:1,UnitRef:1,SaleTypeRef:1,Fee:125,CustomerGroupingRef:null}],
   ['warehouses','/api/Stocks',{StockID:1,Code:41,Title:'Warehouse',IsActive:true}],
   ['stock','/api/Items/Inventories/',{ItemRef:1,StockeRef:1,TracingRef:null,Quantity:12.5}],
   ['proformas','/api/Quotations',{ID:1,Number:18,Date:'2026-12-01',CustomerRef:4,CurrencyRef:1,Price:100}],
   ['invoices','/api/invoices/',{InvoiceID:1,Number:19,Date:'2026-12-01',CustomerRef:4,CurrencyRef:1,Price:125,NetPrice:120,PaymentStatus:'not imported'}],
 ] as const;
 let calls=0;
 for(const [resource,path,row] of scenarios) {
   const result=await previewSepidarV101Resource(cfg,{resource,loginToken:'abc.def.ghi'},async(url,init)=>{
     calls++;assert.equal(String(url),'https://example.test'+path);assert.equal(init?.method,'GET');
     assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');
     return Response.json(Array.from({length:21},()=>row));
   });
   assert.equal(result.total,21);assert.equal(result.sample.length,20);assert.equal(result.truncated,true);
   assert.ok(!JSON.stringify(result).includes('not imported'));assert.ok(!JSON.stringify(result).includes('private'));
 }
 await assert.rejects(previewSepidarV101Resource(cfg,{resource:'/api/Receipts/BasedOnInvoice/',loginToken:'abc.def.ghi'},async()=>{calls++;throw Error();}),/RESOURCE_UNKNOWN/);
 await assert.rejects(previewSepidarV101Resource(cfg,{resource:'stock',loginToken:'abc.def.ghi'},async()=>Response.json([{ItemRef:1,Quantity:22}])),/RESOURCE_MAPPING_INVALID/);
 assert.equal(calls,6);
});
