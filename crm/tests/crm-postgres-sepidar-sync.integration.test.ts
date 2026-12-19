import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {database,closeDatabase} from '../../server/db/connection.ts';
import {configureSepidarDurableSync,disableSepidarDurableSync,runSepidarDurableSyncCycle,sepidarDurableSyncStatus,readSepidarOperationalPage,readSepidarCustomerDossier,checkSepidarSalesEvidence} from '../server/sepidarDurableSync.ts';

import {checkSepidarSale} from '../server/sepidarSalesGate.ts';

test('durable Sepidar GET sync encrypts keys, persists changed stock, fences overlapping/revoked workers and retains last good data',async()=>{
  const url=new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL||'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
  assert.equal(url.pathname,'/sanatpish_crm');
  Object.assign(process.env,{DATABASE_URL:url.toString(),DATA_BACKEND:'postgres',DATABASE_SCHEMA:'crm',DATABASE_ENV:'test',DATABASE_SSL:'disable',CRM_RUNTIME_BACKEND:'postgres',CRM_PREVIEW_MODE:'0',CRM_SEPIDAR_SYNC_ENABLED:'1',CRM_SEPIDAR_SYNC_KEY:'ab'.repeat(32)});
  const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const env={...process.env,CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://sepidar.example.test',
    CRM_SEPIDAR_V101_INTEGRATION_ID:'1001',CRM_SEPIDAR_V101_AUTH_SCHEME:'bearer',
    CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),
    CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1',CRM_SEPIDAR_V101_BATCH_READ:'1'};
  const credentials={loginToken:'aaa.bbb.ccc'};
  let quantity=3,authorized=true,fail=false,credit=11;
  let entered:()=>void=()=>{},release:()=>void=()=>{};
  let block:Promise<void>|undefined;
  const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
  const request:typeof fetch=async(input,init)=>{
    assert.equal(init?.method,'GET');
    const url=new URL(String(input));assert.equal(url.origin,'https://sepidar.example.test');
    if(url.pathname==='/api/General/GenerationVersion')return json({GenerationVersion:'101',LockNumber:'fixture'});
    if(url.pathname==='/api/IsAuthorized')return json(authorized);
    if(url.pathname==='/api/Customers')return json([
      {CustomerID:71,Code:'SYNC-TEST-71',Title:'Fixture customer',CustomerType:1,Remainder:credit,CreditRemainder:40},
      {CustomerID:72,Code:'SYNC-TEST-72',Title:'Other customer',CustomerType:1,Remainder:999,CreditRemainder:999}
    ]);
    if(url.pathname==='/api/Quotations')return json([
      {ID:1,Number:101,Date:'2026-01-01',CustomerRef:71,CurrencyRef:1,Price:100,NetPrice:90},
      {ID:2,Number:102,Date:'2026-01-01',CustomerRef:72,CurrencyRef:1,Price:999,NetPrice:999}
    ]);
    if(url.pathname==='/api/invoices/')return json([
      {InvoiceID:3,Number:103,Date:'2026-01-01',CustomerRef:71,CurrencyRef:1,Price:300,NetPrice:290}
    ]);
    if(url.pathname==='/api/PriceNoteItems')return json([{PriceNoteItemID:1,ItemRef:1,UnitRef:1,SaleTypeRef:1,CustomerGroupingRef:null,TracingRef:null,Fee:100}]);
    if(url.pathname==='/api/Items')return json([{ItemID:1,Code:'P1',Title:'Fixture product',UnitID:1,IsActive:true}]);
    if(url.pathname==='/api/Stocks')return json([{StockID:2,Code:'W2',Title:'Fixture warehouse',IsActive:true}]);
    if(url.pathname==='/api/Items/Inventories/'){if(block){entered();await block;}return fail?json({},502):json([{ItemRef:1,StockeRef:2,TracingRef:null,Quantity:quantity}]);}
    throw new Error('unexpected path');
  };
  async function snapshot(){
    return (await database().query("SELECT rows,row_count FROM crm.sepidar_sync_snapshots WHERE resource='stock'")).rows[0];
  }
  try {
    await configureSepidarDurableSync(env,credentials,['stock','products','warehouses','prices'],request);
    const sealed=(await database().query('SELECT encrypted_credentials FROM crm.sepidar_sync_config WHERE id=1')).rows[0].encrypted_credentials;
    assert.ok(typeof sealed==='string'&&!sealed.includes(credentials.loginToken));
    assert.equal((await sepidarDurableSyncStatus(env)).enabled,true);
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    assert.equal((await snapshot()).rows[0].quantity,3);
    const page=await readSepidarOperationalPage(env,'stock');
    assert.equal(page.status,'recent');
    assert.equal(page.sourceRecords[0].quantity,3);
    assert.equal(page.sourceRecords[0].productLabel,'Fixture product');
    assert.equal(page.sourceRecords[0].warehouseLabel,'Fixture warehouse');
    assert.equal((await readSepidarOperationalPage(env,'stock',0,'999')).sourceRecords.length,0);
    assert.equal((await readSepidarOperationalPage(env,'prices')).status,'recent');
    assert.equal(await checkSepidarSalesEvidence(env,['P1'],['prices','stock']),'recent');
    assert.equal(await checkSepidarSalesEvidence(env,['unknown'],['prices']),'missing_mapping');
    const eligibleDb={priceListItems:[{sku:'SKU1',accountingCode:'P1',isActive:true}]} as any;
    assert.equal((await checkSepidarSale(eligibleDb,{items:[{sku:'SKU1'}],resources:['prices','stock']},env)).ok,true);
    assert.equal((await checkSepidarSale(eligibleDb,{items:[{sku:'unmapped'}],resources:['prices']},env)).ok,false);
    await database().query("UPDATE crm.sepidar_sync_snapshots SET read_at=now()-interval '121 seconds' WHERE resource='prices'");
    assert.equal(await checkSepidarSalesEvidence(env,['P1'],['prices']),'stale');
    assert.equal((await checkSepidarSale(eligibleDb,{items:[{sku:'SKU1'}],resources:['prices']},env)).ok,false);
    quantity=8;
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    assert.equal((await snapshot()).rows[0].quantity,8);
    assert.equal((await readSepidarOperationalPage(env,'stock')).sourceRecords[0].quantity,8);
    await configureSepidarDurableSync(env,credentials,['stock'],request);
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    fail=true;
    assert.equal(await runSepidarDurableSyncCycle(env,request),'failed');
    assert.equal((await snapshot()).rows[0].quantity,8);
    assert.equal((await readSepidarOperationalPage(env,'stock')).status,'stale');
    fail=false;authorized=false;
    assert.equal(await runSepidarDurableSyncCycle(env,request),'authorization_required');
    assert.equal(await runSepidarDurableSyncCycle(env,request),'idle');
    authorized=true;
    await configureSepidarDurableSync(env,credentials,['stock'],request);
    assert.equal((await readSepidarOperationalPage(env,'stock')).status,'pending');
    quantity=20;
    const began=new Promise<void>(resolve=>{entered=resolve;});
    block=new Promise<void>(resolve=>{release=resolve;});
    const pending=runSepidarDurableSyncCycle(env,request);
    try {
      assert.equal(await Promise.race([began.then(()=>true),pending.then(()=>false)]),true);
      assert.equal(await runSepidarDurableSyncCycle(env,request),'idle');
      await disableSepidarDurableSync(env);
    } finally {release();}
    assert.equal(await pending,'failed');
    assert.equal((await snapshot()).rows[0].quantity,8);
    assert.equal((await sepidarDurableSyncStatus(env)).state,'disabled');
    assert.equal((await readSepidarOperationalPage(env,'stock')).sourceRecords.length,0);
    assert.equal((await database().query('SELECT encrypted_credentials FROM crm.sepidar_sync_config WHERE id=1')).rows[0].encrypted_credentials,null);
    // A CRM-local approval is mandatory; unrelated customers' documents never leave the read model.
    await database().query(`INSERT INTO crm.contacts (
      id,source_system,external_id,name,type,accounting_code,customer_code,owner,
      price_list_id,grade_code,payment_profile_default_method,portal_account_enabled,portal_account_status,portal_account_site_url,portal_account_username,
      created_at_date,raw_date,updated_at,accent_color,
      payment_profile_cash_discount_percent,payment_profile_credit_limit,payment_profile_credit_used,
      payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,
      payment_profile_active_checks_count,payment_profile_active_checks_amount
      ) VALUES ('cnt-sync-test-71','crm','fixture-sync-71','Fixture customer','person','SYNC-TEST-71','C-SYNC-TEST-71','Fixture',
      'fixture-price-list','E','cash',false,'not_created','','','2026-01-01','2026-01-01',now()::text,'teal',0,0,0,0,0,0,0,0)`);
    await configureSepidarDurableSync(env,credentials,['customers','proformas','invoices'],request);
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    const contactId='cnt-sync-test-71';
    const unlinked=await readSepidarCustomerDossier(env,contactId);
    assert.equal(unlinked.status,'confirmation_required');
    assert.equal(unlinked.candidate,null);
    assert.equal(unlinked.customer,null);
    const candidate=await readSepidarCustomerDossier(env,contactId,0,true);
    assert.ok(candidate.candidate?.confirmation);
    assert.equal((await readSepidarCustomerDossier(env,contactId,0,true,{actorId:'fixture-admin',confirmation:'wrong'})).status,'confirmation_expired');
    await assert.rejects(readSepidarCustomerDossier(env,contactId,0,false,{actorId:'fixture-staff',confirmation:candidate.candidate!.confirmation}));
    const linked=await readSepidarCustomerDossier(env,contactId,0,true,{actorId:'fixture-admin',confirmation:candidate.candidate!.confirmation});
    assert.equal(linked.status,'recent');
    assert.equal(linked.customer?.remainder,11);
    assert.equal((await checkSepidarSale({priceListItems:[]} as any,{creditContactId:contactId,requireCredit:true},env)).ok,true);
    const creditDb={priceListItems:[],contacts:[{id:contactId,currentDebt:0,paymentProfile:{creditLimit:50,creditUsed:0}}],creditReservations:[]} as any;
    const creditRequest={creditContactId:contactId,requireCredit:true,creditAmount:10,creditCurrency:'IRR'};
    assert.equal((await checkSepidarSale(creditDb,creditRequest,env)).ok,false);
    const verifiedCurrencyEnv={...env,CRM_SEPIDAR_CREDIT_CURRENCY:'IRR',CRM_CREDIT_PROFILE_CURRENCY:'IRR'};
    assert.equal((await checkSepidarSale(creditDb,creditRequest,verifiedCurrencyEnv)).ok,true);
    assert.equal((await checkSepidarSale(creditDb,{...creditRequest,creditAmount:12},verifiedCurrencyEnv)).ok,false);
    assert.deepEqual(linked.quotations.sourceRecords.map(r=>r.documentNumber),[101]);
    assert.deepEqual(linked.invoices.sourceRecords.map(r=>r.documentNumber),[103]);
    credit=18;
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    assert.equal((await readSepidarCustomerDossier(env,contactId)).customer?.remainder,18);
    await database().query("UPDATE crm.contacts SET accounting_code='SYNC-TEST-72' WHERE id=$1",[contactId]);
    assert.equal((await readSepidarCustomerDossier(env,contactId)).status,'conflict');
    await database().query("UPDATE crm.contacts SET accounting_code='SYNC-TEST-71' WHERE id=$1",[contactId]);
    await configureSepidarDurableSync(env,credentials,['customers','proformas','invoices'],request);
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    assert.equal((await readSepidarCustomerDossier(env,contactId)).status,'confirmation_required');
    assert.equal((await readSepidarCustomerDossier(env,contactId)).quotations.sourceRecords.length,0);
    await disableSepidarDurableSync(env);

  } finally {release();await closeDatabase();}
});
