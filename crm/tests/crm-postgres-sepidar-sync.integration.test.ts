import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {database,closeDatabase,transaction} from '../../server/db/connection.ts';
import {configureSepidyarV1Sync,runSepidyarV1SyncCycle} from '../server/sepidyarV1SyncService.ts';
import {configureSepidarDurableSync,disableSepidarDurableSync,runSepidarDurableSyncCycle,sepidarDurableSyncStatus,readSepidarOperationalPage,readSepidarResourceSnapshotPage,readSepidarCustomerDossier,checkSepidarSalesEvidence} from '../server/sepidarDurableSync.ts';

import {checkSepidarSale} from '../server/sepidarSalesGate.ts';
import express from 'express';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import {crmRepo,installCrmRepositoryAdapter} from '../server/db.ts';
import {PostgresCrmRepository} from '../server/postgresRepository.ts';
import {invalidateRelationalTableMetadata} from '../database/relational-snapshot.ts';
import {createPostgresCrmRuntime} from '../server/postgresRuntime.ts';
import {crmAuthorizationMiddleware} from '../server/authorization.ts';
import {createOperationsRouter} from '../server/routes/operationsRoutes.ts';
import {createFinanceSupplyRouter} from '../server/routes/financeSupplyRoutes.ts';
import {createInventoryFulfillmentRouter} from '../server/routes/inventoryFulfillmentRoutes.ts';
import {createInventoryReservationRouter} from '../server/routes/inventoryReservationRoutes.ts';
import {hashSessionToken} from '../server/security.ts';
import {buildDefaultRoles} from '../server/schemaV3.ts';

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
    const genericSnapshot=await readSepidarResourceSnapshotPage(env,'stock');
    assert.equal(genericSnapshot.status,'recent');
    assert.equal(genericSnapshot.total,1);
    assert.equal(genericSnapshot.records[0].quantity,3);
    assert.equal((await readSepidarResourceSnapshotPage(env,'invoices')).status,'not_selected');
    assert.equal((await readSepidarOperationalPage(env,'stock',0,'999')).sourceRecords.length,0);
    assert.equal((await readSepidarOperationalPage(env,'prices')).status,'recent');
    assert.equal(await checkSepidarSalesEvidence(env,['P1'],['prices','stock']),'recent');
    assert.equal(await checkSepidarSalesEvidence(env,['unknown'],['prices']),'missing_mapping');
    await database().query('UPDATE crm.sepidyar_v1_sync_config SET enabled=false WHERE id=1');
    const eligibleDb={priceListItems:[{sku:'P1',accountingCode:'P1',isActive:true}]} as any;
    const legacyStockCannotAuthorizeV1Sale=await checkSepidarSale(eligibleDb,{items:[{sku:'P1',quantity:1,unitPrice:100}],resources:['prices','stock']},env);
    assert.equal(legacyStockCannotAuthorizeV1Sale.ok,false);
    if(!legacyStockCannotAuthorizeV1Sale.ok)assert.equal(legacyStockCannotAuthorizeV1Sale.code,'SEPIDAR_V1_STOCK_NOT_CONFIGURED');
    assert.equal((await checkSepidarSale(eligibleDb,{items:[{sku:'P1',quantity:1,unitPrice:0}],resources:['prices']},env)).ok,false);
    await database().query("UPDATE crm.sepidar_sync_snapshots SET read_at=now()-interval '121 seconds' WHERE resource='prices'");
    assert.equal(await checkSepidarSalesEvidence(env,['P1'],['prices']),'stale');
    const staleLegacyStillCannotAuthorizeV1Sale=await checkSepidarSale(eligibleDb,{items:[{sku:'P1',quantity:1,unitPrice:100}],resources:['prices','stock']},env);
    assert.equal(staleLegacyStillCannotAuthorizeV1Sale.ok,false);
    if(!staleLegacyStillCannotAuthorizeV1Sale.ok)assert.equal(staleLegacyStillCannotAuthorizeV1Sale.code,'SEPIDAR_V1_STOCK_NOT_CONFIGURED');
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
    const grade=(await database().query("SELECT id,code FROM crm.price_lists WHERE code='E'")).rows[0];
    assert.ok(grade?.id,'round-trip fixture has the actual grade E price list');
    await database().query(`INSERT INTO crm.contacts (
      id,source_system,external_id,name,type,accounting_code,customer_code,owner,
      price_list_id,grade_code,payment_profile_default_method,portal_account_enabled,portal_account_status,portal_account_site_url,portal_account_username,
      created_at_date,raw_date,updated_at,accent_color,
      payment_profile_cash_discount_percent,payment_profile_credit_limit,payment_profile_credit_used,
      payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,
      payment_profile_active_checks_count,payment_profile_active_checks_amount
      ) VALUES ('cnt-sync-test-71','crm','fixture-sync-71','Fixture customer','person','SYNC-TEST-71','C-SYNC-TEST-71','Fixture',
      $1,$2,'cash',false,'not_created','','','2026-01-01','2026-01-01',now()::text,'teal',0,0,0,0,0,0,0,0)`,[grade.id,grade.code]);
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
    const legacyOnlyCredit=await checkSepidarSale({priceListItems:[]} as any,{creditContactId:contactId,requireCredit:true},env);
    assert.equal(legacyOnlyCredit.ok,false);
    if(!legacyOnlyCredit.ok)assert.equal(legacyOnlyCredit.code,'SEPIDAR_CREDIT_V1_UNVERIFIED');
    const creditDb={priceListItems:[],contacts:[{id:contactId,currentDebt:0,paymentProfile:{creditLimit:50,creditUsed:0}}],creditReservations:[]} as any;
    const creditRequest={creditContactId:contactId,requireCredit:true,creditAmount:10,creditCurrency:'IRR'};
    const v1Credit=await checkSepidarSale(creditDb,creditRequest,env);
    assert.equal(v1Credit.ok,false);
    if(!v1Credit.ok)assert.equal(v1Credit.code,'SEPIDAR_CREDIT_V1_UNVERIFIED');
    const verifiedCurrencyEnv={...env,CRM_SEPIDAR_CREDIT_CURRENCY:'IRR',CRM_CREDIT_PROFILE_CURRENCY:'IRR'};
    const legacyCurrencyDoesNotOverrideV1=await checkSepidarSale(creditDb,creditRequest,verifiedCurrencyEnv);
    assert.equal(legacyCurrencyDoesNotOverrideV1.ok,false);
    if(!legacyCurrencyDoesNotOverrideV1.ok)assert.equal(legacyCurrencyDoesNotOverrideV1.code,'SEPIDAR_CREDIT_V1_UNVERIFIED');
    const zeroGradePrice=await checkSepidarSale(creditDb,{items:[{sku:'P1',quantity:1,unitPrice:0}],resources:['prices']},env);
    assert.equal(zeroGradePrice.ok,false);
    if(!zeroGradePrice.ok)assert.equal(zeroGradePrice.code,'GRADE_PRICE_UNAVAILABLE');
    assert.equal((await checkSepidarSale(creditDb,{items:[{sku:'P1',quantity:1,unitPrice:100}],resources:['prices']},env)).ok,true);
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
    // Exercise actual staff HTTP routes after all additive migrations are present.
    // The relational runtime must not treat the separately managed Sepidar cache as business data.
    Object.assign(process.env,env);
    await configureSepidarDurableSync(env,credentials,['customers','proformas','invoices','products','prices','stock'],request);
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    const runtime=createPostgresCrmRuntime(new PostgresCrmRepository());
    const restore=installCrmRepositoryAdapter(runtime.adapter);
    const token='ci-sepidar-http-session-never-production';
    let server:ReturnType<express.Express['listen']>|undefined;
    try{
      // The adopted relational runtime requires the singleton seller profile even in
      // isolated integration databases; seed only when absent and never overwrite it.
      await database().query(`INSERT INTO crm.seller_profile (
        id,name,national_id,economic_code,registration_or_national_no,postal_code,
        phone,fax,address,default_tax_enabled,default_tax_percent,default_validity_days,
        next_proforma_serial,next_invoice_serial,updated_at
      ) VALUES (1,'CI Seller','', '', '', '', '', '', '', false,0,1,1,1,now()::text)
      ON CONFLICT (id) DO NOTHING`);
      await database().query(`INSERT INTO crm.system_settings (
        id,company_name,default_currency,currency_rounding_policy,
        sms_provider_status,online_gateway_contract_status,updated_at
      ) VALUES (
        1,'Sanat Pish CI','TOMAN','round_nearest_integer',
        'not_connected','contract_only_not_connected',now()::text
      ) ON CONFLICT (id) DO NOTHING`);
      await database().query(`INSERT INTO crm.accounting_config (
        id,provider_name,base_url,auth_type,auth_header_name,
        endpoints_pull_prices_path,endpoints_pull_customer_balance_path,
        endpoints_push_customer_path,endpoints_push_invoice_path,
        field_mapping_sku_field,field_mapping_title_field,field_mapping_unit_field,
        field_mapping_stock_field,field_mapping_base_price_field,
        field_mapping_grade_a_field,field_mapping_grade_b_field,
        field_mapping_grade_c_field,field_mapping_grade_d_field,
        field_mapping_grade_e_field,auto_sync_enabled,sync_interval_minutes
      ) VALUES (
        1,'CI disabled','https://ci.invalid','bearer','Authorization',
        '/prices','/balances','/customers','/invoices',
        'sku','title','unit','stock','price',
        'gradeA','gradeB','gradeC','gradeD','gradeE',false,60
      ) ON CONFLICT (id) DO NOTHING`);
      await database().query(`INSERT INTO crm.website_integration (
        id,site_name,site_url,framework,webhook_url,webhook_secret_ref
      ) VALUES (
        1,'Sanat Pish CI','https://ci.invalid','React',
        'https://ci.invalid/webhook',NULL
      ) ON CONFLICT (id) DO NOTHING`);
      await database().query(`INSERT INTO crm.sanatpish_config (
        id,base_url,client_id,last_sync_status
      ) VALUES (1,'https://ci.invalid','ci-test','idle')
      ON CONFLICT (id) DO NOTHING`);
      await database().query(`INSERT INTO crm.sync_state (
        id,polling_enabled,is_paused,interval_seconds,is_currently_polling,
        consecutive_failures,stats_total_polls,stats_new_inquiries_imported,
        stats_new_customers_imported,stats_conflicts_recovered
      ) VALUES (1,false,false,60,false,0,0,0,0,0)
      ON CONFLICT (id) DO NOTHING`);
      await database().query(`INSERT INTO crm.settings_lists (id)
      VALUES (1) ON CONFLICT (id) DO NOTHING`);
      await database().query(`INSERT INTO crm.sms_gateway_config (
        id,provider,provider_label,default_sender_line,is_connected,
        last_balance_rials,last_balance_sms_count,estimated_cost_per_part_rials,updated_at
      ) VALUES (1,'kavenegar','CI disabled fixture','',false,0,0,0,now()::text)
      ON CONFLICT (id) DO NOTHING`);
      await runtime.runWithSnapshot(()=>crmRepo.update(db=>{
        const now=new Date().toISOString();
        if(!db.roles.some(r=>r.code==='super_admin')){
          db.roles.push(...buildDefaultRoles(now));
        }
        let staff=db.users.find(u=>u.id==='ci-postgres-staff');
        const role=db.roles.find(r=>r.code==='super_admin');
        if(!staff && role){
          staff={
            id:'ci-postgres-staff',fullName:'CI PostgreSQL Staff',
            username:'ci-postgres-staff',email:'ci-postgres-staff@example.test',
            roleIds:[role.id],dataScope:'all',commercialLimits:{...role.defaultCommercialLimits},
            passwordHash:'ci-only-not-a-real-password-hash',isActive:true,
            createdAt:now,updatedAt:now,revision:1
          };
          db.users.push(staff);
        }
        assert.ok(staff&&role);
        staff.roleIds=[role.id];staff.isActive=true;staff.dataScope='all';
        db.userSessions.push({id:'ci-sepidar-http-session',userId:staff.id,tokenHash:hashSessionToken(token),
          createdAt:now,lastActiveAt:now,expiresAt:new Date(Date.now()+300000).toISOString()});
        db.priceListItems.unshift({id:'ci-sepidar-catalog',sku:'P1',accountingCode:'P1',title:'Fixture product',
          category:'Fixture',unit:'عدد',stockQuantity:20,basePrice:100,prices:{[grade.id]:100},isActive:true,updatedAt:now});
      }));
      const app=express();app.use(express.json());app.use(runtime.middleware);app.use(crmAuthorizationMiddleware);
      app.use(createOperationsRouter());app.use(createFinanceSupplyRouter());app.use(createInventoryReservationRouter());app.use(createInventoryFulfillmentRouter());
      server=app.listen(0,'127.0.0.1');await once(server,'listening');
      const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
      const api=async(method:string,path:string,body?:unknown)=>{
        const res=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          ...(body===undefined?{}:{body:JSON.stringify(body)})});
        return {status:res.status,body:await res.json() as any};
      };
      const salePayload={contactId,paymentMethod:'cash',currency:'IRR',createOrderDirectly:true,
        items:[{id:'ci-line-1',sku:'P1',title:'Fixture product',unit:'عدد',quantity:2,unitPrice:100}]};
      await database().query("UPDATE crm.sepidar_sync_snapshots SET read_at=now()-interval '121 seconds' WHERE resource='prices'");
      const blocked=await api('POST','/api/crm/quick-sale',salePayload);
      assert.equal(blocked.status,409,JSON.stringify(blocked.body));
      assert.equal(blocked.body.code,'SEPIDAR_V1_STOCK_NOT_CONFIGURED');
      assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
      const stillBlocked=await api('POST','/api/crm/quick-sale',salePayload);
      assert.equal(stillBlocked.status,409,JSON.stringify(stillBlocked.body));
      assert.equal(stillBlocked.body.code,'SEPIDAR_V1_STOCK_NOT_CONFIGURED',
        'even a fresh V101 snapshot cannot authorize a V1 sale');

      // Mock the canonical V1 source in this isolated CI database. Never use V101
      // evidence or seed a fake production stock row to make this workflow pass.
      const v1Env={...env,CRM_SEPIDYAR_V1_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64')};
      const v1Origin='https://v1-sync-ci.example.test';
      const v1Config=await transaction(client=>configureSepidyarV1Sync(client,{
        origin:v1Origin,username:'v1-quick-sale-ci',password:'v1-ci-only',
        resources:['customers','products','warehouses','stockSummary','units','saleTypes','currencies','quotations','invoices']
      },v1Env));
      const v1Request:typeof fetch=async(input)=>{
        const url=new URL(String(input));assert.equal(url.origin,v1Origin);
        const payload=(data:unknown)=>Response.json({success:true,statusCode:200,data});
        switch(url.pathname){
          case '/api/auth/Authentication/Login': return payload({token:'ci.header.signature-with-sufficient-length'});
          case '/api/v1/Party/Get': return payload({party:[]});
          case '/api/v1/Item/Get': return payload({items:[{itemID:601,code:'P1',title:'Fixture product',unit:'عدد',unitRef:1,sellable:true,isActive:true}]});
          case '/api/v1/Stock/Get': return payload({stocks:[{stockID:701,code:7,title:'Fixture warehouse',isActive:true}]});
          case '/api/v1/ItemStockSummary/Get': return payload({itemstocksummary:[{itemStockSummaryID:801,stockRef:701,itemRef:601,tracingRef:0,unitRef:1,fiscalYearRef:1405,inputQuantity:20,outputQuantity:0,quantity:20,saleQuantity:0,saleWithReserveQuantity:0,feedFromClosingOperation:false,itemCode:'P1',itemTitle:'Fixture product',stockCode:'7',stockTitle:'Fixture warehouse',unitTitle:'عدد',fiscalYearTitle:'1405'}]});
          case '/api/v1/Unit/Get': return payload({units:[{unitID:1,title:'عدد'}]});
          case '/api/v1/SaleType/Get': return payload({saletype:[{saleTypeId:1,number:'1',title:'Cash'}]});
          case '/api/v1/Currency/Get': return payload({currencys:[{currencyID:1,title:'IRR'}]});
          case '/api/v1/Quotation/Get': return payload({quotations:[]});
          case '/api/v1/Invoice/Get': return payload({invoices:[]});
          default: throw new Error('Unexpected mocked V1 resource '+url.pathname);
        }
      };
      const v1Sync=await runSepidyarV1SyncCycle(v1Env,v1Request);
      assert.equal(v1Sync.claimed,true);
      assert.deepEqual(v1Sync.resources.map(resource=>resource.state),v1Config.resources.map(()=> 'ok'));
      const conflictingSku=await api('POST','/api/crm/quick-sale',{...salePayload,items:[
        {...salePayload.items[0],id:'ci-sepidar-catalog',sku:'UNKNOWN-SKU'}
      ]});
      assert.equal(conflictingSku.status,409,JSON.stringify(conflictingSku.body));
      assert.equal(conflictingSku.body.code,'PRICE_ITEM_NOT_FOUND');
      const excess=await api('POST','/api/crm/quick-sale',{...salePayload,items:[
        {...salePayload.items[0],quantity:11},
        {...salePayload.items[0],id:'ci-line-2',quantity:10},
      ]});
      assert.equal(excess.status,409,JSON.stringify(excess.body));
      assert.equal(excess.body.code,'SEPIDAR_INSUFFICIENT_SELLABLE_STOCK');
      const sale=await api('POST','/api/crm/quick-sale',salePayload);
      assert.equal(sale.status,201,JSON.stringify(sale.body));
      const order=sale.body.order;
      assert.ok(order?.id);assert.equal(order.financialStatus,'unpaid');
      const originalHistory=(await database().query('SELECT * FROM crm.orders_history WHERE parent_id=$1 ORDER BY position',[order.id])).rows[0];
      assert.ok(originalHistory);
      const premature=await api('POST','/api/crm/shipments',{orderId:order.id,method:'freight',carrierName:'Fixture',trackingCode:'CI-0'});
      assert.equal(premature.status,409);assert.equal(premature.body.code,'FULFILLMENT_FINANCE_REQUIRED');
      const payment=await api('POST','/api/crm/finance/payments',{contactId,orderId:order.id,proformaId:order.proformaId,
        currency:order.currency,amount:order.payableAmount,method:'cash',referenceNumber:'CI-RECEIPT'});
      assert.equal(payment.status,201,JSON.stringify(payment.body));
      assert.equal(payment.body.data.verificationStatus,'pending');
      const paid=await api('POST','/api/crm/finance/payments/'+payment.body.data.id+'/verify',{decision:'approved'});
      assert.equal(paid.status,200,JSON.stringify(paid.body));
      const noReservation=await api('POST','/api/crm/shipments',{orderId:order.id,method:'freight',carrierName:'Fixture',trackingCode:'CI-NO-RES'});
      assert.equal(noReservation.status,409,JSON.stringify(noReservation.body));assert.equal(noReservation.body.code,'SHIPMENT_RESERVATION_REQUIRED');
      const openingReceipt=await api('POST','/api/crm/inventory/receipts',{receipt_code:'CI-OPENING-'+order.id.slice(0,8),warehouse_name:'Fixture warehouse',receipt_date:new Date().toISOString().slice(0,10),items:[{sku:'P1',title:'Fixture product',unit:'عدد',expected_qty:2,received_qty:2}]});
      assert.equal(openingReceipt.status,201,JSON.stringify(openingReceipt.body));
      const inventoryReservation=await api('POST','/api/crm/inventory/reservations',{reservation_code:'CI-RES-'+order.id.slice(0,8),sku:'P1',quantity_reserved:2,order_id:order.id,contact_id:contactId,expires_at:new Date(Date.now()+3600000).toISOString(),note:'Isolated CI fixture reservation'});
      assert.equal(inventoryReservation.status,201,JSON.stringify(inventoryReservation.body));
      const supply=await api('POST','/api/crm/supply',{orderId:order.id,sku:'P1',requestedQty:2});
      assert.equal(supply.status,201,JSON.stringify(supply.body));
      const supplyPath='/api/crm/supply/'+supply.body.data.id;
      const available=await api('PATCH',supplyPath,{status:'available',availableQty:2});
      assert.equal(available.status,200,JSON.stringify(available.body));
      const reserved=await api('PATCH',supplyPath,{status:'ready_for_delivery',reservedQty:2});
      assert.equal(reserved.status,200,JSON.stringify(reserved.body));
      const invoice=await api('POST','/api/crm/orders/'+order.id+'/issue-final-invoice',{});
      assert.equal(invoice.status,201,JSON.stringify(invoice.body));
      for(let index=1;index<=2;index++){
        const ship=await api('POST','/api/crm/shipments',{orderId:order.id,method:'freight',carrierName:'Fixture',
          trackingCode:'CI-'+index,items:[{orderItemId:order.items[0].id,sku:'P1',quantity:1}]});
        assert.equal(ship.status,201,JSON.stringify(ship.body));
        const invalidExit=await api('POST','/api/crm/warehouse/exit-checks',{
          check_code:'CI-INVALID-EXIT-'+index,order_id:order.id,shipment_id:ship.body.data.id,line_checks:[]
        });
        assert.equal(invalidExit.status,422,JSON.stringify(invalidExit.body));
        const exitLines=await api('GET',`/api/crm/warehouse/exit-checks/shipments/${encodeURIComponent(ship.body.data.id)}/lines?order_id=${encodeURIComponent(order.id)}`);
        assert.equal(exitLines.status,200,JSON.stringify(exitLines.body));
        const lineChecks=exitLines.body.data.map((line:any)=>({...line,counted_quantity:line.quantity,result:'passed',failure_reason:''}));
        const exitCheck=await api('POST','/api/crm/warehouse/exit-checks',{
          check_code:'CI-EXIT-'+index,order_id:order.id,shipment_id:ship.body.data.id,
          line_checks:lineChecks,items_checked:lineChecks.length,items_passed:lineChecks.length,items_failed:0
        });
        assert.equal(exitCheck.status,201,JSON.stringify(exitCheck.body));
        const approved=await api('PATCH','/api/crm/warehouse/exit-checks/'+exitCheck.body.data.id,{status:'passed'});
        assert.equal(approved.status,200,JSON.stringify(approved.body));
        const departed=await api('POST','/api/crm/warehouse/shipments/'+ship.body.data.id+'/dispatch',{});
        assert.equal(departed.status,200,JSON.stringify(departed.body));
        const delivered=await api('POST','/api/crm/warehouse/shipments/'+ship.body.data.id+'/deliveries',{
          delivery_id:'CI-DELIVERY-'+index,proof_reference:'CI-POD-'+index,delivered_at:new Date().toISOString(),
          items:[{sku:'P1',quantity:1}]
        });
        assert.equal(delivered.status,200,JSON.stringify(delivered.body));
      }
      const persisted=await runtime.runWithSnapshot(()=>crmRepo.read().orders.find(o=>o.id===order.id));
      assert.equal(persisted?.financialStatus,'paid');
      assert.equal(persisted?.items[0].shippedQuantity,2);
      assert.equal(persisted?.shippingStatus,'delivered');
      assert.equal(persisted?.status,'completed');
      assert.ok(persisted?.finalInvoiceId);
      const returnPayload={type:'partial_return',orderId:order.id,contactId,reasonCategory:'mismatch',reasonDetails:'CI fixture return',
        items:[{sku:'P1',quantity:1,unitPrice:99999}],refundAmount:0};
      const excessive=await api('POST','/api/crm/returns',{...returnPayload,items:[{sku:'P1',quantity:3}]});
      assert.equal(excessive.status,409,JSON.stringify(excessive.body));assert.equal(excessive.body.code,'RETURN_QUANTITY_EXCEEDED');
      const returnRes=await api('POST','/api/crm/returns',returnPayload);
      assert.equal(returnRes.status,201,JSON.stringify(returnRes.body));
      assert.equal(returnRes.body.data.quantityApplied,false);
      assert.equal(returnRes.body.data.items[0].unitPrice,100);
      assert.equal(await runtime.runWithSnapshot(()=>crmRepo.read().orders.find(o=>o.id===order.id)?.items[0].returnedQuantity),0);
      const overlapping=await api('POST','/api/crm/returns',{...returnPayload,items:[{sku:'P1',quantity:2}]});
      assert.equal(overlapping.status,409,JSON.stringify(overlapping.body));
      const returnPath='/api/crm/returns/'+returnRes.body.data.id;
      const noApproval=await api('PATCH',returnPath,{status:'completed',resolution:'accounting_credit_note'});
      assert.equal(noApproval.status,409,JSON.stringify(noApproval.body));
      const accepted=await api('PATCH',returnPath,{status:'approved',resolution:'accounting_credit_note'});
      assert.equal(accepted.status,200,JSON.stringify(accepted.body));
      assert.equal(await runtime.runWithSnapshot(()=>crmRepo.read().orders.find(o=>o.id===order.id)?.items[0].returnedQuantity),0);
      const noReceipt=await api('PATCH',returnPath,{status:'completed'});
      assert.equal(noReceipt.status,409,JSON.stringify(noReceipt.body));assert.equal(noReceipt.body.code,'RETURN_WAREHOUSE_RECEIPT_REQUIRED');
      const warehouseReceipt=await api('POST',returnPath+'/warehouse-receipt',{});
      assert.equal(warehouseReceipt.status,200,JSON.stringify(warehouseReceipt.body));
      assert.equal(warehouseReceipt.body.data.items[0].sku,'P1');
      const duplicateWarehouseReceipt=await api('POST',returnPath+'/warehouse-receipt',{});
      assert.equal(duplicateWarehouseReceipt.status,200,JSON.stringify(duplicateWarehouseReceipt.body));
      assert.equal(duplicateWarehouseReceipt.body.data.deduplicated,true);
      const completedReturn=await api('PATCH',returnPath,{status:'completed',technicalInspectionNote:'Fixture item physically received'});
      assert.equal(completedReturn.status,200,JSON.stringify(completedReturn.body));assert.equal(completedReturn.body.data.quantityApplied,true);
      const repeat=await api('PATCH',returnPath,{status:'completed',technicalInspectionNote:'Fixture item physically received'});
      assert.equal(repeat.status,200,JSON.stringify(repeat.body));assert.equal(repeat.body.deduplicated,true);
      const afterReturn=await runtime.runWithSnapshot(()=>({order:crmRepo.read().orders.find(o=>o.id===order.id),
        invoice:crmRepo.read().finalInvoices.find(inv=>inv.id===persisted?.finalInvoiceId)}));
      assert.equal(afterReturn.order?.items[0].returnedQuantity,1);
      assert.equal(afterReturn.order?.items[0].shippedQuantity,2);
      assert.equal(afterReturn.invoice?.accountingStatus,'needs_revision');
      const finalHistory=(await database().query('SELECT * FROM crm.orders_history WHERE parent_id=$1 ORDER BY position',[order.id])).rows;
      const historyIdentity=originalHistory.row_id??originalHistory.id;
      assert.equal(finalHistory.filter(r=>(r.row_id??r.id)===historyIdentity).length,1);
      assert.equal(finalHistory.map(r=>Number(r.position)).join(','),finalHistory.map((_,i)=>i).join(','));
      assert.equal((await database().query("SELECT count(*)::int AS n FROM crm.sepidar_sync_snapshots")).rows[0].n>=6,true);
      // The exact cache exception must not weaken the business-schema JSON prohibition.
      await database().query("ALTER TABLE crm.contacts ADD COLUMN ci_forbidden_json jsonb");
      invalidateRelationalTableMetadata();
      try { await assert.rejects(new PostgresCrmRepository().readVersioned(),/contacts.ci_forbidden_json/); }
      finally {
        await database().query("ALTER TABLE crm.contacts DROP COLUMN ci_forbidden_json");
        invalidateRelationalTableMetadata();
      }
    } finally {
      if(server)await new Promise<void>((resolve,reject)=>server!.close(error=>error?reject(error):resolve()));
      restore();
    }
    await disableSepidarDurableSync(env);

  } finally {release();await closeDatabase();}
});
