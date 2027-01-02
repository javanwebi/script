import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {closeDatabase,transaction} from '../../server/db/connection.ts';
import {readSepidyarV1CustomerProfile} from '../server/sepidyarCustomerProfile.ts';
import {configureSepidyarV1Sync,runSepidyarV1SyncCycle,resolveSepidyarV1ContactPartyRef,readSepidyarV1ReferencePage,readSepidyarV1SalesDocumentsPage,persistSepidyarSalesDocuments,publishSepidyarDocumentOwnerEvents,changedSepidyarDocumentPartyRefs} from '../server/sepidyarV1SyncService.ts';

const databaseUrl=process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL;
if(!databaseUrl)throw new Error('CRM_ROUNDTRIP_TEST_DATABASE_URL_REQUIRED');
process.env.DATA_BACKEND='postgres';
process.env.DATABASE_URL=databaseUrl;
process.env.DATABASE_ENV='test';
process.env.DATABASE_SCHEMA='crm';
process.env.CRM_SEPIDYAR_V1_ENCRYPTION_KEY=Buffer.alloc(32,9).toString('base64');
after(async()=>{await closeDatabase();});

test('persists V1 snapshots and syncs customers independently when another selected resource fails',async()=>{
 const origin='https://v1-sync-ci.example.test';
 const username='v1-sync-ci-operator';
 const password='v1-sync-ci-password';
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots');
  await client.query("DELETE FROM crm.contacts WHERE external_id LIKE 'sepidyar:%'");
 });
 const config=await transaction(client=>configureSepidyarV1Sync(client,{
  origin,username,password,resources:['customers','products']
 }));
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidar_customer_links WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_proforma_delivery_events WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1',[config.sourceBinding]);
 });
 await transaction(client=>client.query(
  'DELETE FROM crm."event_outbox" WHERE aggregate_id=$1',
  [config.sourceBinding+':customers']
 ));
 const token='ci.header.signature-with-sufficient-length';
 const request:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login'))
   return Response.json({success:true,data:{token}});
  if(url.endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[{
   partyId:501,type:'1',name:'CI V1 Customer',lastName:'',code:'CI-V1-501',
   isCustomer:true,phone:'02100000000',email:'ci-v1@example.test',maximumCredit:0
  }]}});
  if(url.endsWith('/api/v1/Item/Get'))
   return Response.json({success:false,statusCode:500,message:'source query failed'});
  throw new Error('unexpected V1 resource request');
 };
 const result=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(result.claimed,true);
 assert.deepEqual(result.resources,[
  {resource:'customers',state:'ok',rowCount:1},
  {resource:'products',state:'failed',rowCount:null}
 ]);
 const verified=await transaction(async client=>{
  const contact=await client.query(
   'SELECT id,name,source_system,external_id,accounting_code FROM crm.contacts WHERE external_id=$1',
   ['sepidyar:'+config.sourceBinding+':501']
  );
  const snapshots=await client.query(
   'SELECT resource,row_count FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 ORDER BY resource',
   [config.sourceBinding]
  );
  const states=await client.query(
   'SELECT resource,state,last_row_count,last_error_code FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 ORDER BY resource',
   [config.sourceBinding]
  );
  const overall=await client.query('SELECT state,lease_token,lease_until FROM crm.sepidyar_v1_sync_config WHERE id=1');
  return {contact:contact.rows,snapshots:snapshots.rows,states:states.rows,overall:overall.rows[0]};
 });
 assert.equal(verified.contact.length,1);
 assert.equal(verified.contact[0].name,'CI V1 Customer');
 assert.equal(verified.contact[0].source_system,'sepidyar_v1');
 const fullProfile=await transaction(client=>readSepidyarV1CustomerProfile(client,config.sourceBinding,'501',true));
 assert.equal(fullProfile.status,'ok');
 assert.equal(fullProfile.customer?.name,'CI V1 Customer');
 assert.equal(fullProfile.customer?.maximumCredit,0);
 const limitedProfile=await transaction(client=>readSepidyarV1CustomerProfile(client,config.sourceBinding,'501',false));
 assert.equal(limitedProfile.customer?.maximumCredit,undefined);
 const unrelatedProfile=await transaction(client=>readSepidyarV1CustomerProfile(client,config.sourceBinding,'999',true));
 assert.equal(unrelatedProfile.status,'missing_in_source');
 assert.equal(unrelatedProfile.customer,null);
 assert.deepEqual(verified.snapshots,[{resource:'customers',row_count:1}]);
 assert.equal(verified.states.find(x=>x.resource==='customers')?.state,'ok');
 assert.equal(verified.states.find(x=>x.resource==='products')?.state,'failed');
 assert.equal(verified.overall.state,'partial');
 assert.equal(verified.overall.lease_token,null);
 assert.equal(verified.overall.lease_until,null);
 const syncEvents=await transaction(async client=>(await client.query(
  `SELECT event_type,aggregate_type,aggregate_id,payload
     FROM crm."event_outbox"
    WHERE event_type='sepidyar_resource_synced' AND aggregate_id=$1
    ORDER BY created_at,id`,
  [config.sourceBinding+':customers']
 )).rows);
 assert.equal(syncEvents.length,0,'initial customer import must not emit a customer notification');

 // A recurring import must not overwrite an operator's manual CRM edit or churn the contact row.
 const manualBefore=await transaction(async client=>{
  await client.query("UPDATE crm.contacts SET phone='manual-preserved' WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501']);
  return (await client.query("SELECT id,updated_at FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501'])).rows[0];
 });
 const repeated=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(repeated.resources[0]?.state,'ok');
 const manualAfter=await transaction(async client=>({
  rows:(await client.query("SELECT id,phone,updated_at FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501'])).rows
 }));
 assert.equal(manualAfter.rows.length,1);
 assert.equal(manualAfter.rows[0].id,manualBefore.id);
 assert.equal(manualAfter.rows[0].phone,'manual-preserved');
 assert.equal(String(manualAfter.rows[0].updated_at),String(manualBefore.updated_at));

 // Upstream edits update untouched source-owned fields, but not a manual edit.
 const changedRequest:typeof fetch=async(input,init)=>{
  if(String(input).endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[{
   partyId:501,type:'1',name:'CI V1 Renamed',lastName:'',code:'CI-V1-501',
   isCustomer:true,phone:'02111111111',email:'ci-v1@example.test',maximumCredit:0
  }]}});
  return request(input,init);
 };
 const changedResult=await runSepidyarV1SyncCycle(process.env,changedRequest);
 assert.equal(changedResult.resources[0]?.state,'ok');
 const changedCustomer=await transaction(async client=>(await client.query(
  "SELECT id,name,phone FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501']
 )).rows[0]);
 assert.equal(changedCustomer.id,manualBefore.id);
 assert.equal(changedCustomer.name,'CI V1 Renamed');
 assert.equal(changedCustomer.phone,'manual-preserved');
 const customerChangeEventRows=await transaction(async client=>(await client.query(
  `SELECT id,payload,correlation_id FROM crm."event_outbox" WHERE event_type='sepidyar_resource_synced' AND aggregate_id=$1 ORDER BY created_at,id`,
  [config.sourceBinding+':customers']
 )).rows);
 assert.equal(customerChangeEventRows.length,1,JSON.stringify({resources:changedResult.resources,events:customerChangeEventRows}));

 // A reviewed canonical customer link takes precedence over source-owned contacts.
 await transaction(async client=>{
  await client.query(`
   INSERT INTO crm.sepidar_customer_links
    (source_binding,contact_id,source_customer_id,accounting_code,generation,approved_by)
   VALUES($1,$2,'501','CI-V1-501',1,'ci-test')
   ON CONFLICT(source_binding,contact_id) DO NOTHING
  `,[config.sourceBinding,verified.contact[0].id]);
  await client.query(`UPDATE crm.contacts SET portal_account_enabled=true,portal_account_status='active',
    portal_account_portal_user_id='ci-portal-user' WHERE id=$1`,[verified.contact[0].id]);
  const firstOwnerEvent=await publishSepidyarDocumentOwnerEvents(client,config.sourceBinding,'quotations',Number(config.generation),['501'],'fixture-snapshot-a');
  assert.equal(firstOwnerEvent,1);
  const duplicateOwnerEvent=await publishSepidyarDocumentOwnerEvents(client,config.sourceBinding,'quotations',Number(config.generation),['501'],'fixture-snapshot-a');
  assert.equal(duplicateOwnerEvent,0,'a deduplicated conflict is not reported as a newly published event');
  const ownerEvents=await client.query(`SELECT aggregate_type,payload FROM crm."event_outbox"
    WHERE event_type='customer_workspace_changed' AND correlation_id=$1`,[config.sourceBinding]);
  assert.equal(ownerEvents.rows.length,1,'same owner and same source snapshot must create one outbox event');
  assert.equal(ownerEvents.rows[0].aggregate_type,'portal_customer');
  assert.equal(ownerEvents.rows[0].payload.customerKey,'ci-portal-user');
  assert.equal(ownerEvents.rows[0].payload.resource,'quotations');
  await client.query(`UPDATE crm.contacts SET portal_account_enabled=false WHERE id=$1`,[verified.contact[0].id]);
  const disabledOwnerEvent=await publishSepidyarDocumentOwnerEvents(client,config.sourceBinding,'quotations',Number(config.generation),['501'],'fixture-snapshot-b');
  assert.equal(disabledOwnerEvent,0,'disabled customer portal must not receive source-change events');
  assert.equal(await resolveSepidyarV1ContactPartyRef(client,config.sourceBinding,verified.contact[0].id),'501');
 });
 // A newly received accounting quotation enters the sales queue once, and a
 // later source refresh must not reset a salesperson's delivery decision.
 const quotation={
  quotationID:9901,customerPartyRef:501,quotationRef:null,customerRealName:'CI V1 Customer',
  number:'Q-9901',date:'1405/10/09',expirationDate:'1405/10/10',currencyRef:1,
  price:1000,netPrice:1100,discount:0,addition:0,tax:100,duty:0,closed:false,
  quotationItem:[{
   quotationItemID:99011,itemRef:601,itemCode:'P-601',itemTitle:'CI Product',
   quantity:2,unitTitle:'عدد',fee:500,price:1000,netPrice:1100,stocks:[]
  }]
 };
 const delivery=await transaction(async client=>{
  await persistSepidyarSalesDocuments(client,config.sourceBinding,'quotations',Number(config.generation),new Date().toISOString(),[quotation]);
  const first=await client.query(
   'SELECT status,contact_id FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=9901',
   [config.sourceBinding]
  );
  assert.equal(first.rows.length,1);
  assert.equal(first.rows[0].status,'needs_review');
  assert.equal(first.rows[0].contact_id,verified.contact[0].id);
  await client.query(
   "UPDATE crm.sepidyar_v1_proforma_delivery SET status='ready_to_send' WHERE source_binding=$1 AND external_document_id=9901",
   [config.sourceBinding]
  );
  await persistSepidyarSalesDocuments(client,config.sourceBinding,'quotations',Number(config.generation),new Date().toISOString(),[quotation]);
  const state=await client.query(
   'SELECT status,contact_id FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=9901',
   [config.sourceBinding]
  );
  const events=await client.query(
   "SELECT count(*)::int AS total FROM crm.sepidyar_v1_proforma_delivery_events WHERE source_binding=$1 AND external_document_id=9901 AND event_type='detected'",
   [config.sourceBinding]
  );
  const items=await client.query(
   "SELECT item_title,quantity FROM crm.sepidyar_v1_sales_document_items WHERE source_binding=$1 AND resource='quotations' AND document_external_id=9901",
   [config.sourceBinding]
  );
  return {state:state.rows[0],events:Number(events.rows[0].total),items:items.rows};
 });
 assert.equal(delivery.state.status,'ready_to_send');
 assert.equal(delivery.state.contact_id,verified.contact[0].id);
 assert.equal(delivery.events,1,'repeated source sync must not create duplicate delivery events');
 assert.equal(delivery.items.length,1);
 assert.equal(delivery.items[0].item_title,'CI Product');
 assert.equal(Number(delivery.items[0].quantity),2);
 const revisedQuotation={...quotation,netPrice:1200,quotationItem:[{...quotation.quotationItem[0],netPrice:1200}]};
 const revised=await transaction(async client=>{
  await persistSepidyarSalesDocuments(client,config.sourceBinding,'quotations',Number(config.generation),new Date().toISOString(),[revisedQuotation]);
  const state=await client.query(
   'SELECT status,customer_action,sent_at FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=9901',
   [config.sourceBinding]
  );
  const events=await client.query(
   "SELECT count(*)::int AS total FROM crm.sepidyar_v1_proforma_delivery_events WHERE source_binding=$1 AND external_document_id=9901 AND event_type='source_updated'",
   [config.sourceBinding]
  );
  return {state:state.rows[0],events:Number(events.rows[0].total)};
 });
 assert.equal(revised.state.status,'needs_review','a changed accounting quotation must return to sales review');
 assert.equal(revised.state.customer_action,null);
 assert.equal(revised.state.sent_at,null);
 assert.equal(revised.events,1,'a changed source document must produce one review event');
 // A conflicting external customer must not replace the last successful snapshot.
 const conflictRequest:typeof fetch=async(input,init)=>{
  if(String(input).endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[{
   partyId:502,type:'1',name:'Conflicting CI Customer',lastName:'',code:'CI-V1-501',isCustomer:true,maximumCredit:0
  }]}});
  return request(input,init);
 };
 const conflict=await runSepidyarV1SyncCycle(process.env,conflictRequest);
 assert.equal(conflict.resources[0]?.state,'failed');
 const preserved=await transaction(async client=>{
  const snapshot=await client.query("SELECT rows->0->>'partyId' AS party_id FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 AND resource='customers'",[config.sourceBinding]);
  const state=await client.query("SELECT state,last_error_code,last_row_count FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource='customers'",[config.sourceBinding]);
  return {snapshot:snapshot.rows[0],state:state.rows[0]};
 });
 assert.equal(preserved.snapshot.party_id,'501');
 assert.deepEqual(preserved.state,{state:'failed',last_error_code:'SEPIDYAR_V1_CUSTOMER_LINK_CONFLICT',last_row_count:1});

 // Reconfiguration while a request is in flight revokes the old worker's lease.
 const staleRequest:typeof fetch=async(input,init)=>{
  if(String(input).endsWith('/api/v1/Party/Get')){
   await transaction(client=>configureSepidyarV1Sync(client,{origin,username,password,resources:['customers']}));
   return Response.json({success:false,statusCode:500,message:'source query failed'});
  }
  return request(input,init);
 };
 const stale=await runSepidyarV1SyncCycle(process.env,staleRequest);
 assert.deepEqual(stale.resources,[{resource:'customers',state:'stale',rowCount:null}]);
 const staleState=await transaction(async client=>{
  const state=await client.query("SELECT last_error_code,generation FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource='customers'",[config.sourceBinding]);
  const current=await client.query('SELECT state,generation FROM crm.sepidyar_v1_sync_config WHERE id=1');
  return {state:state.rows[0],current:current.rows[0]};
 });
 assert.equal(staleState.state.last_error_code,'SEPIDYAR_V1_CUSTOMER_LINK_CONFLICT');
 assert.equal(Number(staleState.current.generation),Number(staleState.state.generation)+1);
 assert.equal(staleState.current.state,'pending');
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidar_customer_links WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_proforma_delivery_events WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.contacts WHERE external_id=$1',['sepidyar:'+config.sourceBinding+':501']);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
  await client.query('DELETE FROM crm."event_outbox" WHERE aggregate_id LIKE $1',[config.sourceBinding+':%']);
 });
});



test('a late successful old-generation worker cannot overwrite the newer committed Sepidyar snapshot',async()=>{
 const origin='https://v1-generation-race-ci.example.test',username='v1-generation-race-operator',password='v1-generation-race-password';
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots');
  await client.query('DELETE FROM crm.contacts WHERE external_id LIKE $1',['sepidyar:%']);
  await client.query('DELETE FROM crm.sepidar_customer_links');
 });
 const first=await transaction(client=>configureSepidyarV1Sync(client,{origin,username,password,resources:['customers']}));
 const token='ci.header.signature-with-sufficient-length';
 let reached!:()=>void;
 const oldRequestStarted=new Promise<void>(resolve=>{reached=resolve;});
 let releaseOld!:(response:Response)=>void;
 const oldResponse=new Promise<Response>(resolve=>{releaseOld=resolve;});
 const oldRequest:typeof fetch=async input=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login'))return Response.json({success:true,data:{token}});
  if(url.endsWith('/api/v1/Party/Get')){
   reached();
   return oldResponse;
  }
  throw new Error('unexpected old-generation request');
 };
 const oldWorker=runSepidyarV1SyncCycle(process.env,oldRequest);
 await oldRequestStarted;
 const second=await transaction(client=>configureSepidyarV1Sync(client,{origin,username,password,resources:['customers']}));
 assert.equal(second.generation,first.generation+1);
 const newRequest:typeof fetch=async input=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login'))return Response.json({success:true,data:{token}});
  if(url.endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[{
   partyId:501,type:'1',name:'Newest CI Customer',lastName:'',code:'GEN-RACE-501',
   isCustomer:true,phone:'02100000001',email:'new-generation@example.test',maximumCredit:0
  }]}});
  throw new Error('unexpected new-generation request');
 };
 const newest=await runSepidyarV1SyncCycle(process.env,newRequest);
 assert.deepEqual(newest.resources,[{resource:'customers',state:'ok',rowCount:1}]);
 releaseOld(Response.json({success:true,data:{party:[{
  partyId:501,type:'1',name:'Stale CI Customer',lastName:'',code:'GEN-RACE-501',
  isCustomer:true,phone:'02100000002',email:'stale-generation@example.test',maximumCredit:0
 }]} }));
 const stale=await oldWorker;
 assert.deepEqual(stale.resources,[{resource:'customers',state:'stale',rowCount:null}]);
 const persisted=await transaction(async client=>{
  const snapshot=await client.query("SELECT generation,rows->0->>'name' AS name FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 AND resource='customers'",[second.sourceBinding]);
  const state=await client.query("SELECT generation,state,last_error_code,last_row_count FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource='customers'",[second.sourceBinding]);
  const contact=await client.query("SELECT name,email FROM crm.contacts WHERE external_id=$1",['sepidyar:'+second.sourceBinding+':501']);
  const config=await client.query('SELECT generation,state FROM crm.sepidyar_v1_sync_config WHERE id=1');
  return {snapshot:snapshot.rows[0],state:state.rows[0],contact:contact.rows[0],config:config.rows[0]};
 });
 assert.equal(Number(persisted.snapshot.generation),second.generation);
 assert.equal(persisted.snapshot.name,'Newest CI Customer');
 assert.equal(Number(persisted.state.generation),second.generation);
 assert.equal(persisted.state.state,'ok');
 assert.equal(persisted.state.last_error_code,null);
 assert.equal(Number(persisted.config.generation),second.generation);
 assert.equal(persisted.contact.name,'Newest CI Customer');
 assert.equal(persisted.contact.email,'new-generation@example.test');
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidar_customer_links WHERE source_binding=$1',[second.sourceBinding]);
  await client.query('DELETE FROM crm.contacts WHERE external_id=$1',['sepidyar:'+second.sourceBinding+':501']);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1',[second.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1',[second.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
 });
});

test('normalizes products, warehouses and stock balances with enforced source dependencies',async()=>{
 const origin='http://78.39.83.109:8585',username='v1-reference-operator',password='v1-reference-password';
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
  await client.query('DELETE FROM crm.sepidyar_v1_stock_balances');
  await client.query('DELETE FROM crm.sepidyar_v1_products');
  await client.query('DELETE FROM crm.sepidyar_v1_warehouses');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots');
 });
 const config=await transaction(client=>configureSepidyarV1Sync(client,{
  origin,username,password,resources:['stockSummary','warehouses','products','units']
 }));
 const token='ci.header.signature-with-sufficient-length';
 const request:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login'))return Response.json({success:true,data:{token}});
  if(url.endsWith('/api/v1/Item/Get'))return Response.json({success:true,data:{items:[{
   itemID:601,code:'P-601',title:'CI Product',unit:'عدد',unitRef:1,saleUnitRef:0,
   sellable:true,isActive:true
  }]}});
  if(url.endsWith('/api/v1/Stock/Get'))return Response.json({success:true,data:{stocks:[{
   stockID:701,code:7,title:'CI Warehouse',phone:null,address:null,accountSLRef:0,isActive:true
  }]}});
  if(url.endsWith('/api/v1/Unit/Get'))return Response.json({success:true,data:{units:[{unitID:901,title:'عدد'}]}});
  if(url.endsWith('/api/v1/ItemStockSummary/Get'))return Response.json({success:true,data:{itemstocksummary:[{
   itemStockSummaryID:801,stockRef:701,itemRef:601,tracingRef:0,unitRef:1,fiscalYearRef:1405,
   inputQuantity:10,outputQuantity:2,quantity:8,saleQuantity:1,saleWithReserveQuantity:2,
   feedFromClosingOperation:false,itemCode:'P-601',itemTitle:'CI Product',stockCode:'7',
   stockTitle:'CI Warehouse',unitTitle:'عدد',fiscalYearTitle:'1405'
  }]}});
  throw new Error('unexpected V1 resource request');
 };
 const result=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(result.claimed,true);
 assert.deepEqual(result.resources,[
  {resource:'products',state:'ok',rowCount:1},
  {resource:'warehouses',state:'ok',rowCount:1},
  {resource:'stockSummary',state:'ok',rowCount:1},
  {resource:'units',state:'ok',rowCount:1}
 ]);
 const rows=await transaction(async client=>{
  const products=await client.query('SELECT external_id,code,title,unit_title,unit_ref,sale_unit_ref FROM crm.sepidyar_v1_products WHERE source_binding=$1',[config.sourceBinding]);
  const warehouses=await client.query('SELECT external_id,code,title,account_sl_ref FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1',[config.sourceBinding]);
  const stock=await client.query('SELECT external_id,item_ref,warehouse_ref,tracing_ref,quantity FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1',[config.sourceBinding]);
  const reference=await client.query("SELECT external_id,title FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1 AND resource='units'",[config.sourceBinding]);
  const overall=await client.query('SELECT state,origin FROM crm.sepidyar_v1_sync_config WHERE id=1');
  return {products:products.rows,warehouses:warehouses.rows,stock:stock.rows,reference:reference.rows,overall:overall.rows[0]};
 });
 assert.deepEqual(rows.overall,{state:'ok',origin});
 assert.deepEqual(rows.products,[{external_id:'601',code:'P-601',title:'CI Product',unit_title:'عدد',unit_ref:'1',sale_unit_ref:null}]);
 assert.deepEqual(rows.warehouses,[{external_id:'701',code:'7',title:'CI Warehouse',account_sl_ref:null}]);
 assert.deepEqual(rows.stock,[{external_id:'801',item_ref:'601',warehouse_ref:'701',tracing_ref:null,quantity:'8'}]);
 assert.deepEqual(rows.reference,[{external_id:'901',title:'عدد'}]);
 const changedRequest:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login'))return Response.json({success:true,data:{token}});
  if(url.endsWith('/api/v1/Item/Get'))return Response.json({success:true,data:{items:[{itemID:601,code:'P-601-NEW',title:'Updated Product',unit:'بسته',unitRef:1,saleUnitRef:2,sellable:true,isActive:false}]}});
  if(url.endsWith('/api/v1/Stock/Get'))return Response.json({success:true,data:{stocks:[{stockID:701,code:7,title:'Updated Warehouse',phone:'02111111111',address:'New address',accountSLRef:0,isActive:false}]}});
  if(url.endsWith('/api/v1/ItemStockSummary/Get'))return Response.json({success:true,data:{itemstocksummary:[{itemStockSummaryID:801,stockRef:701,itemRef:601,tracingRef:0,unitRef:1,fiscalYearRef:1405,inputQuantity:20,outputQuantity:3,quantity:17,saleQuantity:2,saleWithReserveQuantity:3,feedFromClosingOperation:false,itemCode:'P-601-NEW',itemTitle:'Updated Product',stockCode:'7',stockTitle:'Updated Warehouse',unitTitle:'بسته',fiscalYearTitle:'1405'}]}});
  if(url.endsWith('/api/v1/Unit/Get'))return Response.json({success:true,data:{units:[{unitID:901,title:'بسته'}]}});
  throw new Error('unexpected changed V1 resource request');
 };
 const changedResult=await runSepidyarV1SyncCycle(process.env,changedRequest);
 assert.equal(changedResult.claimed,true);
 assert.deepEqual(changedResult.resources.map(x=>x.state),['ok','ok','ok','ok']);
 const refreshed=await transaction(async client=>({
  product:(await client.query('SELECT code,title,unit_title,is_active FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND external_id=601',[config.sourceBinding])).rows[0],
  warehouse:(await client.query('SELECT title,phone,address,is_active FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1 AND external_id=701',[config.sourceBinding])).rows[0],
  stock:(await client.query('SELECT quantity,input_quantity,output_quantity FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1 AND external_id=801',[config.sourceBinding])).rows[0],
  unit:(await client.query("SELECT title FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1 AND resource='units' AND external_id=901",[config.sourceBinding])).rows[0]
 }));
 assert.deepEqual(refreshed.product,{code:'P-601-NEW',title:'Updated Product',unit_title:'بسته',is_active:false});
 assert.deepEqual(refreshed.warehouse,{title:'Updated Warehouse',phone:'02111111111',address:'New address',is_active:false});
 assert.deepEqual(refreshed.stock,{quantity:'17',input_quantity:'20',output_quantity:'3'});
 assert.deepEqual(refreshed.unit,{title:'بسته'});
 const deletedRequest:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login'))return Response.json({success:true,data:{token}});
  if(url.endsWith('/api/v1/Item/Get'))return Response.json({success:true,data:{items:[]}});
  if(url.endsWith('/api/v1/Stock/Get'))return Response.json({success:true,data:{stocks:[]}});
  if(url.endsWith('/api/v1/ItemStockSummary/Get'))return Response.json({success:true,data:{itemstocksummary:[]}});
  if(url.endsWith('/api/v1/Unit/Get'))return Response.json({success:true,data:{units:[]}});
  throw new Error('unexpected deleted V1 resource request');
 };
 await transaction(client=>client.query('DELETE FROM crm."event_outbox" WHERE correlation_id=$1',[config.sourceBinding]));
 const deleted=await runSepidyarV1SyncCycle(process.env,deletedRequest);
 assert.equal(deleted.claimed,true);
 assert.deepEqual(deleted.resources.map(x=>[x.resource,x.state,x.rowCount]),[
  ['products','ok',0],['warehouses','ok',0],['stockSummary','ok',0],['units','ok',0]
 ]);
 const removed=await transaction(async client=>({
  products:(await client.query('SELECT count(*)::int AS n FROM crm.sepidyar_v1_products WHERE source_binding=$1',[config.sourceBinding])).rows[0].n,
  warehouses:(await client.query('SELECT count(*)::int AS n FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1',[config.sourceBinding])).rows[0].n,
  stock:(await client.query('SELECT count(*)::int AS n FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1',[config.sourceBinding])).rows[0].n,
  units:(await client.query("SELECT count(*)::int AS n FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1 AND resource='units'",[config.sourceBinding])).rows[0].n
 }));
 assert.deepEqual(removed,{products:0,warehouses:0,stock:0,units:0});
 // Both initial snapshot and post-FK-reconciliation events must be committed;
 // otherwise an open inventory screen can refresh before the stale rows vanish.
 const deletionEvents=await transaction(async client=>(await client.query(
   `SELECT payload->>'resource' AS resource,count(*)::int AS count
     FROM crm."event_outbox" WHERE correlation_id=$1 AND event_type='sepidyar_resource_synced'
       AND payload->>'rowCount'='0' GROUP BY payload->>'resource' ORDER BY resource`,
   [config.sourceBinding])).rows);
 assert.deepEqual(deletionEvents,[{resource:'products',count:2},{resource:'stockSummary',count:1},{resource:'units',count:1},{resource:'warehouses',count:2}]);
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_products WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
 });
});


test('imports all seven live-verified reference resources into typed relational columns',async()=>{
 const origin='http://78.39.83.109:8585',username='v1-all-reference-'+Date.now(),password='v1-reference-password';
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
  await client.query('DELETE FROM crm.sepidyar_v1_reference_records');
  await client.query('DELETE FROM crm.sepidyar_v1_stock_balances');
  await client.query('DELETE FROM crm.sepidyar_v1_products');
  await client.query('DELETE FROM crm.sepidyar_v1_warehouses');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots');
  await client.query("DELETE FROM crm.contacts WHERE external_id LIKE 'sepidyar:%'");
 });
 const resources=['customers','products','warehouses','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'] as const;
 const config=await transaction(client=>configureSepidyarV1Sync(client,{origin,username,password,resources}));
 await transaction(client=>client.query('DELETE FROM crm."event_outbox" WHERE correlation_id=$1',[config.sourceBinding]));
 const token='ci.header.signature-with-sufficient-length';
 const request:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login'))return Response.json({success:true,data:{token}});
  if(url.endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[{partyId:501,type:'1',name:'Reference Customer',lastName:'Fixture',code:'REF-501',isCustomer:true,phone:'02100000000',maximumCredit:0}]}});
  if(url.endsWith('/api/v1/PartyPhone/Get'))return Response.json({success:true,data:{partyPhones:[{partyPhoneId:11,partyRef:501,isMain:1,type:1,phone:'02100000000'},{partyPhoneId:18,partyRef:502,isMain:1,type:1,phone:'02111111111'}]}});
  if(url.endsWith('/api/v1/PartyAddress/Get'))return Response.json({success:true,data:{partyAddresss:[{partyAddressId:12,partyRef:501,isMain:1,type:1,address:'Main street',locationRef:3,zipCode:'891',cityTitle:'Yazd',provinceTitle:'Yazd'},{partyAddressId:19,partyRef:502,isMain:1,type:1,address:'Other customer street'}]}});
  if(url.endsWith('/api/v1/Item/Get'))return Response.json({success:true,data:{items:[{itemID:601,code:'P-601',title:'Reference Product',unit:'عدد',unitRef:1,saleUnitRef:0,sellable:true,isActive:true}]}});
  if(url.endsWith('/api/v1/Stock/Get'))return Response.json({success:true,data:{stocks:[{stockID:701,code:7,title:'Reference Warehouse',phone:null,address:null,accountSLRef:0,isActive:true}]}});
  if(url.endsWith('/api/v1/ItemStock/Get'))return Response.json({success:true,data:{itemStocks:[{itemStockID:13,itemRef:601,stockRef:701,stockCode:'7',stockTitle:'Reference Warehouse',itemTitle:'Reference Product',itemCode:'P-601'}]}});
  if(url.endsWith('/api/v1/Unit/Get'))return Response.json({success:true,data:{units:[{unitID:14,title:'عدد'}]}});
  if(url.endsWith('/api/v1/SaleType/Get'))return Response.json({success:true,data:{saletype:[{saleTypeId:15,number:'1',title:'Cash'}]}});
  if(url.endsWith('/api/v1/Location/Get'))return Response.json({success:true,data:{locations:[{locationId:16,title:'Yazd',parent:0}]}});
  if(url.endsWith('/api/v1/Currency/Get'))return Response.json({success:true,data:{currencys:[{currencyID:17,title:'IRR'}]}});
  throw new Error('unexpected V1 reference endpoint: '+url);
 };
 const result=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(result.claimed,true);
 assert.equal(result.resources.length,resources.length);
 assert.ok(result.resources.every(x=>x.state==='ok'));
 const rows=await transaction(async client=>({
  contacts:(await client.query("SELECT name FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501'])).rows,
  references:(await client.query("SELECT resource,external_id,party_ref,phone,address,item_ref,stock_ref,title,number,parent_ref FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1 ORDER BY resource,external_id",[config.sourceBinding])).rows
 }));
 assert.equal(rows.contacts.length,1);
 assert.equal(rows.references.length,9);
 assert.deepEqual(rows.references.find(x=>x.resource==='partyPhones'),{resource:'partyPhones',external_id:'11',party_ref:'501',phone:'02100000000',address:null,item_ref:null,stock_ref:null,title:null,number:null,parent_ref:null});
 assert.deepEqual(rows.references.find(x=>x.resource==='partyAddresses'),{resource:'partyAddresses',external_id:'12',party_ref:'501',phone:null,address:'Main street',item_ref:null,stock_ref:null,title:null,number:null,parent_ref:null});
 assert.deepEqual(rows.references.find(x=>x.resource==='itemStocks'),{resource:'itemStocks',external_id:'13',party_ref:null,phone:null,address:null,item_ref:'601',stock_ref:'701',title:null,number:null,parent_ref:null});
 assert.deepEqual(rows.references.filter(x=>['units','saleTypes','locations','currencies'].includes(x.resource)).map(x=>x.title),['IRR','Yazd','Cash','عدد']);
 await transaction(async client=>{
  const contact=(await client.query("SELECT id FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501'])).rows[0];
  const partyRef=await resolveSepidyarV1ContactPartyRef(client,config.sourceBinding,contact.id);
  assert.equal(partyRef,'501');
  assert.equal(await resolveSepidyarV1ContactPartyRef(client,'f'.repeat(64),contact.id),null);
  assert.equal(await resolveSepidyarV1ContactPartyRef(client,config.sourceBinding,'missing-contact'),null);
  for(const [resource,expected] of [['partyPhones','11'],['partyAddresses','12']]){
   const page=await readSepidyarV1ReferencePage(client,{resource,sourceBinding:config.sourceBinding,generation:config.generation,pageSize:50,offset:0,partyRef});
   assert.equal(page.total,1);
   assert.deepEqual(page.records.map(row=>String(row.external_id)),[expected]);
   assert.ok(page.records.every(row=>String(row.party_ref)==='501'));
  }
 });
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.contacts WHERE external_id=$1',['sepidyar:'+config.sourceBinding+':501']);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
 });
});



test('Sepidyar document invalidations distinguish initial baselines, identical repeats, changes, transfers and removals',()=>{
 const original={quotationID:7,customerPartyRef:501,netPrice:100,quotationItem:[{quotationItemID:71,quantity:2}]};
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',undefined,[original]),[]);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[original],[{quotationItem:[{quantity:2,quotationItemID:71}],netPrice:100,customerPartyRef:501,quotationID:7}]),[],
  'JSON key order changes are not source changes');
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[],[original]),['501']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[original],[{...original,netPrice:101}]),['501']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[original],[{...original,customerPartyRef:502}]),['501','502'],
  'a document owner transfer invalidates both the old and new customer workspace');
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[original],[]),['501']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[{quotationID:'unstable',customerPartyRef:501}],[]),[],
  'a document without a stable numeric source identity never creates an owner invalidation');
 assert.deepEqual(changedSepidyarDocumentPartyRefs('invoices',[{invoiceID:9,customerPartyRef:501}],[]),['501']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('returnedInvoices',[{returnedInvoiceID:10,customerPartyRef:501}],[]),['501']);
});

test('imports verified Sepidyar quotations, invoices and returns as source-owned customer dossier documents',async()=>{
 const origin='http://78.39.83.109:8585',username='v1-sales-doc-ci',password='v1-sales-doc-password';
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
  await client.query('DELETE FROM crm.sepidyar_v1_sales_documents');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots');
  await client.query("DELETE FROM crm.contacts WHERE external_id LIKE 'sepidyar:%'");
 });
 const resources=['customers','products','warehouses','units','saleTypes','currencies','quotations','invoices','returnedInvoices'] as const;
 const config=await transaction(client=>configureSepidyarV1Sync(client,{origin,username,password,resources}));
 const token='ci.header.signature-with-sufficient-length';
 let loginCalls=0;
 const stock=(stockRef:number,quantity:number)=>({
  itemStockSummaryID:900+stockRef,stockRef,itemRef:601,tracingRef:null,order:1,unitRef:1,
  inputQuantity:12,outputQuantity:3,quantity,saleQuantity:5,saleWithReserveQuantity:4,fiscalYearRef:1,
  feedFromClosingOperation:false,itemTitle:null,itemCode:null,stockCode:String(stockRef),stockTitle:'CI Warehouse '+stockRef,
  unitTitle:null,fiscalYearTitle:null
 });
 const line=(id:number,parent:number)=>({[parent===1?'quotationItemID':parent===2?'invoiceItemID':'returnedInvoiceItemID']:id,
  rowID:1,itemRef:601,quantity:2,fee:10,price:20,priceInBaseCurrency:20,discount:0,addition:0,tax:0,
  netPrice:20,taxRate:0,itemCode:'P-601',itemTitle:'CI Product',unitTitle:'عدد',
  ...(parent===1?{stocks:[stock(701,9),stock(702,0)]}:parent===2?{stocks:[stock(701,9)]}:{})});
 const docs={
  quotations:[{quotationID:1101,customerPartyRef:501,customerRealName:'CI Sales Customer',partyCode:'CI-SALES-501',
   number:101,date:'2026-12-29',expirationDate:'2027-01-05',currencyRef:1,saleTypeRef:1,price:40,netPrice:40,
   discount:0,addition:0,tax:0,closed:false,quotationItem:[line(11001,1)]}],
  invoices:[{invoiceID:1201,customerPartyRef:501,customerRealName:'CI Sales Customer',partyCode:'CI-SALES-501',
   number:201,date:'2026-12-29',currencyRef:1,saleTypeRef:1,price:40,netPrice:40,discount:0,addition:0,tax:0,
   closed:true,invoiceItem:[line(12001,2)]}],
  returninvoices:[{returnedInvoiceID:1301,customerPartyRef:501,customerRealName:'CI Sales Customer',number:301,
   date:'2026-12-29',currencyRef:1,saleTypeRef:1,price:20,discount:0,addition:0,tax:0,closed:true,
   returnedInvoiceItem:[line(13001,3)]}]
 };
 const request:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('/api/auth/Authentication/Login')){loginCalls++;return Response.json({success:true,data:{token}});}
  if(url.endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[{
   partyId:501,type:'1',name:'CI Sales Customer',lastName:'',code:'CI-SALES-501',isCustomer:true,
   phone:'02100000000',email:'sales-ci@example.test',maximumCredit:0
  }]}});
  if(url.endsWith('/api/v1/Item/Get'))return Response.json({success:true,data:{items:[{
   itemID:601,code:'P-601',title:'CI Product',unit:'عدد',unitRef:1,saleUnitRef:0,sellable:true,isActive:true
  }]}});
  if(url.endsWith('/api/v1/Stock/Get'))return Response.json({success:true,data:{stocks:[{
   stockID:701,code:7,title:'CI Warehouse',phone:null,address:null,accountSLRef:0,isActive:true
  }]}});
  if(url.endsWith('/api/v1/Unit/Get'))return Response.json({success:true,data:{units:[{unitID:1,title:'عدد'}]}});
  if(url.endsWith('/api/v1/SaleType/Get'))return Response.json({success:true,data:{saletype:[{saleTypeId:1,number:'1',title:'Cash'}]}});
  if(url.endsWith('/api/v1/Currency/Get'))return Response.json({success:true,data:{currencys:[{currencyID:1,title:'IRR'}]}});
  if(url.endsWith('/api/v1/Quotation/Get'))return Response.json({success:true,statusCode:200,data:{quotations:docs.quotations}});
  if(url.endsWith('/api/v1/Invoice/Get'))return Response.json({success:true,statusCode:200,data:{invoices:docs.invoices}});
  if(url.endsWith('/api/v1/ReturnedInvoice/Get'))return Response.json({success:true,statusCode:200,data:{returninvoices:docs.returninvoices}});
  throw new Error('unexpected V1 resource request '+url);
 };
 const first=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(first.claimed,true);
 assert.equal(loginCalls,1,'one successful login is reused for every resource in a sync cycle');
 assert.deepEqual(first.resources.map(x=>[x.resource,x.state]),[
  ['customers','ok'],['products','ok'],['warehouses','ok'],['units','ok'],['saleTypes','ok'],['currencies','ok'],
  ['quotations','ok'],['invoices','ok'],['returnedInvoices','ok']
 ]);
 const page=await transaction(async client=>{
  const result=await readSepidyarV1SalesDocumentsPage(client,{sourceBinding:config.sourceBinding,partyRef:'501',pageSize:20,offset:0});
  const counts=await client.query('SELECT resource,count(*)::int AS documents FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1 GROUP BY resource ORDER BY resource',[config.sourceBinding]);
  return {page:result,counts:counts.rows};
 });
 assert.equal(page.page.total,3);
 assert.deepEqual(page.page.totalsByResource,{quotations:1,invoices:1,returnedInvoices:1});
 assert.deepEqual(page.counts,[{resource:'invoices',documents:1},{resource:'quotations',documents:1},{resource:'returnedInvoices',documents:1}]);
 assert.deepEqual(page.page.records.map(x=>x.external_id).sort(),['1101','1201','1301']);
 const syncEvents=await transaction(async client=>(await client.query(
  `SELECT event_type,aggregate_type,aggregate_id,payload
     FROM crm."event_outbox"
    WHERE event_type='sepidyar_resource_synced' AND correlation_id=$1
      AND aggregate_type IN ('order','proforma')
    ORDER BY aggregate_id`,
  [config.sourceBinding]
 )).rows);
 assert.deepEqual(syncEvents,[],'initial import of historical sales documents must not emit customer-facing events');
 assert.ok(syncEvents.every(x=>x.payload.rowCount===1));
 assert.equal(syncEvents.length,0,'identical repeat of initial document snapshots must remain silent');
 assert.equal(page.page.records.find(x=>x.resource==='quotations')?.items.length,1);
 assert.equal(page.page.records.find(x=>x.resource==='invoices')?.items[0].item_ref,'601');
 const quotationStocks=page.page.records.find(x=>x.resource==='quotations')?.items[0].stocks;
 assert.deepEqual(quotationStocks.map((x:any)=>[x.stock_ref,x.quantity,x.sale_quantity]),[['701','9','5'],['702','0','5']]);
 assert.equal(quotationStocks[0].item_title,null);
 assert.equal(quotationStocks[0].feed_from_closing_operation,false);
 assert.equal(page.page.records.find(x=>x.resource==='invoices')?.items[0].stocks.length,1);
 assert.deepEqual(page.page.records.find(x=>x.resource==='returnedInvoices')?.items[0].stocks,[]);
 const repeated=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(repeated.resources.every(x=>x.state==='ok'),true);
 assert.equal(loginCalls,2,'the next cycle creates one fresh authenticated session');
 const after=await transaction(async client=>({
  docs:(await client.query('SELECT count(*)::int AS count FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1',[config.sourceBinding])).rows[0].count,
  lines:(await client.query('SELECT count(*)::int AS count FROM crm.sepidyar_v1_sales_document_items WHERE source_binding=$1',[config.sourceBinding])).rows[0].count,
  stocks:(await client.query('SELECT count(*)::int AS count FROM crm.sepidyar_v1_sales_document_item_stocks WHERE source_binding=$1',[config.sourceBinding])).rows[0].count
 }));
 assert.equal(after.docs,3);
 assert.equal(after.lines,3);
 assert.equal(after.stocks,3);

 // Link the verified source party to exactly one active portal owner. A changed
 // official document must invalidate that customer's workspace, not staff sockets.
 await transaction(async client=>{
  const contact=(await client.query("SELECT id FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501'])).rows[0];
  assert.ok(contact?.id,'source customer must exist before owner linking');
  await client.query(`INSERT INTO crm.sepidar_customer_links
    (source_binding,contact_id,source_customer_id,accounting_code,generation,approved_by)
    VALUES($1,$2,'501','CI-SALES-501',1,'ci-test')
    ON CONFLICT(source_binding,contact_id) DO NOTHING`,[config.sourceBinding,contact.id]);
  await client.query(`UPDATE crm.contacts SET portal_account_enabled=true,portal_account_status='active',
    portal_account_portal_user_id='ci-sales-portal' WHERE id=$1`,[contact.id]);
 });
 const baselineQuotation=docs.quotations[0];
 docs.quotations=[{...baselineQuotation,netPrice:41}];
 const changedDocument=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(changedDocument.resources.find(x=>x.resource==='quotations')?.state,'ok');
 const ownerInvalidations=async(resource?:string)=>transaction(async client=>(await client.query(`
  SELECT id,payload FROM crm."event_outbox"
   WHERE event_type='customer_workspace_changed' AND aggregate_type='portal_customer'
     AND correlation_id=$1 AND ($2::text IS NULL OR payload->>'resource'=$2)
   ORDER BY id`,[config.sourceBinding,resource??null])).rows);
 const afterChange=await ownerInvalidations();
 assert.equal(afterChange.length,1,'one changed source document snapshot creates one owner-scoped invalidation');
 assert.equal(afterChange[0].payload.customerKey,'ci-sales-portal');
 assert.equal(afterChange[0].payload.resource,'quotations');
 const unchangedDocument=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(unchangedDocument.resources.find(x=>x.resource==='quotations')?.state,'ok');
 assert.equal((await ownerInvalidations()).length,1,'an identical subsequent source snapshot is silent');
 const revertedDocument=await runSepidyarV1SyncCycle(process.env,async(input,init)=>{
  if(String(input).endsWith('/api/v1/Quotation/Get'))return Response.json({success:true,statusCode:200,data:{quotations:[baselineQuotation]}});
  return request(input,init);
 });
 assert.equal(revertedDocument.resources.find(x=>x.resource==='quotations')?.state,'ok');
 assert.equal((await ownerInvalidations()).length,2,'A→B→A is a second real customer invalidation');
 const resourceInvalidations=async()=>transaction(async client=>(await client.query(
  `SELECT id FROM crm."event_outbox" WHERE event_type='sepidyar_resource_synced'
    AND aggregate_id=$1 ORDER BY id`,[config.sourceBinding+':quotations'])).rows);
 assert.equal((await resourceInvalidations()).length,2,'staff resource invalidations preserve source transitions');
 const repeatedRevert=await runSepidyarV1SyncCycle(process.env,async(input,init)=>{
  if(String(input).endsWith('/api/v1/Quotation/Get'))return Response.json({success:true,statusCode:200,data:{quotations:[baselineQuotation]}});
  return request(input,init);
 });
 assert.equal(repeatedRevert.resources.find(x=>x.resource==='quotations')?.state,'ok');
 assert.equal((await ownerInvalidations()).length,2,'identical replays do not create customer duplicates');
 assert.equal((await resourceInvalidations()).length,2,'identical replays do not create staff duplicates');
 const returnedToB=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(returnedToB.resources.find(x=>x.resource==='quotations')?.state,'ok');
 assert.equal((await ownerInvalidations()).length,3,'the same A→B content transition at a later source read is a new legitimate event');
 assert.equal((await resourceInvalidations()).length,3,'staff receives the later legitimate transition exactly once');
 // A malformed nested stock payload must not replace the last successful source observation.
 const malformed:typeof fetch=async(input,init)=>{
  if(String(input).endsWith('/api/v1/Quotation/Get'))return Response.json({success:true,statusCode:200,
   data:{quotations:[{...docs.quotations[0],quotationItem:[{...line(11001,1),stocks:'invalid'}]}]}});
  return request(input,init);
 };
 const rejected=await runSepidyarV1SyncCycle(process.env,malformed);
 assert.equal(rejected.resources.find(x=>x.resource==='quotations')?.state,'failed');
 assert.equal(loginCalls,8,'each of the eight sync cycles reuses one login across all selected resources, including a failed resource');
 const preserved=await transaction(client=>readSepidyarV1SalesDocumentsPage(client,{sourceBinding:config.sourceBinding,partyRef:'501',pageSize:20,offset:0}));
 assert.equal(preserved.records.find(x=>x.resource==='quotations')?.items[0].stocks.length,2);
 const other=await transaction(client=>readSepidyarV1SalesDocumentsPage(client,{sourceBinding:config.sourceBinding,partyRef:'999',pageSize:20,offset:0}));
 assert.equal(other.records.length,0);
 // A successful empty source snapshot soft-removes mirrored sales records (migration 0021):
 // rows and lines are retained for audit, hidden from active reads, while quotation delivery
 // is revoked and CRM contacts are kept.
 await transaction(client=>client.query(
  "UPDATE crm.sepidyar_v1_proforma_delivery SET status='sent' WHERE source_binding=$1 AND external_document_id=1101",
  [config.sourceBinding]));
 const missing:typeof fetch=async(input,init)=>{
  const url=String(input);
  if(url.endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[]}});
  if(url.endsWith('/api/v1/Quotation/Get'))return Response.json({success:true,data:{quotations:[]}});
  if(url.endsWith('/api/v1/Invoice/Get'))return Response.json({success:true,data:{invoices:[]}});
  if(url.endsWith('/api/v1/ReturnedInvoice/Get'))return Response.json({success:true,data:{returninvoices:[]}});
  return request(input,init);
 };
 const removed=await runSepidyarV1SyncCycle(process.env,missing);
 assert.ok(removed.resources.every(x=>x.state==='ok'));
 const archived=await transaction(async client=>({
  page:await readSepidyarV1SalesDocumentsPage(client,{sourceBinding:config.sourceBinding,partyRef:'501',pageSize:20,offset:0}),
  queue:(await client.query("SELECT status,source_fingerprint FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=1101",[config.sourceBinding])).rows[0],
  contacts:(await client.query("SELECT count(*)::int AS total FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501'])).rows[0].total
 }));
 assert.equal(archived.page.total,0);
 assert.deepEqual(archived.page.totalsByResource,{quotations:0,invoices:0,returnedInvoices:0});
 assert.equal(archived.page.customerSourceStatus,'missing_in_source');
 assert.equal(archived.page.records.length,0);
 const deletedCounts=await transaction(async client=>({
  documents:(await client.query('SELECT count(*)::int AS total,count(*) FILTER (WHERE removed_from_source_at IS NOT NULL)::int AS removed FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1',[config.sourceBinding])).rows[0],
  items:(await client.query('SELECT count(*)::int AS total FROM crm.sepidyar_v1_sales_document_items WHERE source_binding=$1',[config.sourceBinding])).rows[0].total,
  stocks:(await client.query('SELECT count(*)::int AS total FROM crm.sepidyar_v1_sales_document_item_stocks WHERE source_binding=$1',[config.sourceBinding])).rows[0].total
 }));
 assert.deepEqual(deletedCounts.documents,{total:3,removed:3},'source-removed documents are soft-removed, not physically deleted');
 assert.ok(deletedCounts.items>0 && deletedCounts.stocks>0,'lines of soft-removed documents are retained for audit');
 assert.equal(archived.contacts,1);
 assert.equal(archived.queue.status,'closed_in_sepidar');
 assert.equal(archived.queue.source_fingerprint,'missing_from_source');
 assert.equal((await ownerInvalidations()).length,6,'a complete source deletion invalidates quotation, invoice and returned-invoice workspaces for the owner');
 assert.equal((await ownerInvalidations('quotations')).length,4,'the quotation deletion creates exactly one quotation invalidation');
 assert.equal((await resourceInvalidations()).length,4,'the staff quotation resource invalidation records the deletion transition');
 const restored=await runSepidyarV1SyncCycle(process.env,request);
 assert.ok(restored.resources.every(x=>x.state==='ok'));
 const restoredState=await transaction(async client=>({
  page:await readSepidyarV1SalesDocumentsPage(client,{sourceBinding:config.sourceBinding,partyRef:'501',pageSize:20,offset:0}),
  queue:(await client.query("SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=1101",[config.sourceBinding])).rows[0],
  removed:(await client.query('SELECT count(*)::int AS n FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1 AND removed_from_source_at IS NOT NULL',[config.sourceBinding])).rows[0].n
 }));
 assert.equal(restoredState.removed,0,'documents that reappear in a complete snapshot are restored');
 assert.equal(restoredState.page.customerSourceStatus,'active');
 assert.equal(restoredState.page.total,3);
 assert.ok(restoredState.page.records.every(x=>x.source_missing===false));
 assert.equal(restoredState.queue.status,'needs_review');
 assert.equal((await ownerInvalidations()).length,9,'restoring all three official document resources creates one invalidation per resource');
 assert.equal((await ownerInvalidations('quotations')).length,5,'restoring the quotation creates one new quotation invalidation');
 assert.equal((await resourceInvalidations()).length,5,'the staff quotation resource invalidation records the restoration transition');
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm."event_outbox" WHERE correlation_id=$1',[config.sourceBinding]);
  await client.query("DELETE FROM crm.contacts WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501']);
 });
});
