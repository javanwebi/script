import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {closeDatabase,transaction} from '../../server/db/connection.ts';
import {configureSepidyarV1Sync,runSepidyarV1SyncCycle} from '../server/sepidyarV1SyncService.ts';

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
 assert.deepEqual(verified.snapshots,[{resource:'customers',row_count:1}]);
 assert.equal(verified.states.find(x=>x.resource==='customers')?.state,'ok');
 assert.equal(verified.states.find(x=>x.resource==='products')?.state,'failed');
 assert.equal(verified.overall.state,'partial');
 assert.equal(verified.overall.lease_token,null);
 assert.equal(verified.overall.lease_until,null);
 // Source repeats must preserve existing CRM fields and never create another row.
 const revisionBefore=await transaction(async client=>{
  await client.query("UPDATE crm.contacts SET phone='manual-preserved' WHERE external_id=$1",['sepidyar:'+config.sourceBinding+':501']);
  const revision=await client.query('SELECT updated_at FROM crm.schema_metadata WHERE id=1');
  return revision.rows[0].updated_at;
 });
 const repeated=await runSepidyarV1SyncCycle(process.env,request);
 assert.equal(repeated.resources[0].state,'ok');
 const repeatedState=await transaction(async client=>{
  const contact=await client.query('SELECT id,phone FROM crm.contacts WHERE external_id=$1',['sepidyar:'+config.sourceBinding+':501']);
  const revision=await client.query('SELECT updated_at FROM crm.schema_metadata WHERE id=1');
  return {contacts:contact.rows,revision:revision.rows[0].updated_at};
 });
 assert.deepEqual(repeatedState.contacts,[{id:verified.contact[0].id,phone:'manual-preserved'}]);
 assert.equal(repeatedState.revision,revisionBefore);
 // Invalid customer data must roll back the snapshot as well as the contact import.
 const invalidRequest:typeof fetch=async(input,init)=>{
  if(String(input).endsWith('/api/v1/Party/Get'))return Response.json({success:true,data:{party:[{
   partyId:502,type:'unknown',name:'Invalid CI Customer',code:'CI-V1-502',isCustomer:true
  }] }});
  return request(input,init);
 };
 const invalid=await runSepidyarV1SyncCycle(process.env,invalidRequest);
 assert.equal(invalid.resources[0].state,'failed');
 const preserved=await transaction(async client=>{
  const result=await client.query("SELECT rows FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 AND resource='customers'",[config.sourceBinding]);
  const state=await client.query("SELECT state,last_row_count FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource='customers'",[config.sourceBinding]);
  return {rows:result.rows[0].rows,state:state.rows[0]};
 });
 assert.equal(preserved.rows[0].partyId,501);
 assert.deepEqual(preserved.state,{state:'failed',last_row_count:1});

 await transaction(async client=>{
  await client.query('DELETE FROM crm.contacts WHERE external_id=$1',['sepidyar:'+config.sourceBinding+':501']);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1',[config.sourceBinding]);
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
  origin,username,password,resources:['stockSummary','warehouses','products']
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
  {resource:'stockSummary',state:'ok',rowCount:1}
 ]);
 const rows=await transaction(async client=>{
  const products=await client.query('SELECT external_id,code,title,unit_title,unit_ref,sale_unit_ref FROM crm.sepidyar_v1_products WHERE source_binding=$1',[config.sourceBinding]);
  const warehouses=await client.query('SELECT external_id,code,title,account_sl_ref FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1',[config.sourceBinding]);
  const stock=await client.query('SELECT external_id,item_ref,warehouse_ref,tracing_ref,quantity FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1',[config.sourceBinding]);
  const overall=await client.query('SELECT state,origin FROM crm.sepidyar_v1_sync_config WHERE id=1');
  return {products:products.rows,warehouses:warehouses.rows,stock:stock.rows,overall:overall.rows[0]};
 });
 assert.deepEqual(rows.overall,{state:'ok',origin});
 assert.deepEqual(rows.products,[{external_id:'601',code:'P-601',title:'CI Product',unit_title:'عدد',unit_ref:'1',sale_unit_ref:null}]);
 assert.deepEqual(rows.warehouses,[{external_id:'701',code:'7',title:'CI Warehouse',account_sl_ref:null}]);
 assert.deepEqual(rows.stock,[{external_id:'801',item_ref:'601',warehouse_ref:'701',tracing_ref:null,quantity:'8'}]);
 await transaction(async client=>{
  await client.query('DELETE FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_products WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1',[config.sourceBinding]);
  await client.query('DELETE FROM crm.sepidyar_v1_sync_config WHERE id=1');
 });
});
