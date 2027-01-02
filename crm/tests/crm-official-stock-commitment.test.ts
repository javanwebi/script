import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficialStockCommitment,OfficialCommitmentError} from '../server/officialStockCommitmentService.ts';
import {readOfficialInventory} from '../server/officialQuotationStock.ts';
const binding='a'.repeat(64);
const line={itemRef:'7',warehouseRef:'2',fiscalYearRef:'1',tracingRef:'',unitTitle:'عدد',quantity:'3'};
function fakeClient(){const calls:any[]=[];return {calls,async query(sql:string,values:any[]=[]){calls.push({sql,values});return {rows:[],rowCount:0};}} as any;}
const base={binding,reservationCode:'R-2',originType:'direct_sale' as const,originId:'order-2',expiresAt:new Date(Date.now()+3600000).toISOString()};
test('official commitment validates exact stock identities before any database write',async()=>{const c=fakeClient();await assert.rejects(()=>createOfficialStockCommitment(c,{...base,lines:[{...line,itemRef:'bad'}]}),e=>e instanceof OfficialCommitmentError&&e.code==='INVALID_STOCK_KEY');assert.equal(c.calls.length,0);});
test('official commitment rejects empty lines and malformed decimal quantities',async()=>{const c=fakeClient();await assert.rejects(()=>createOfficialStockCommitment(c,{...base,lines:[]}),e=>e instanceof OfficialCommitmentError&&e.code==='INVALID_COMMITMENT');await assert.rejects(()=>createOfficialStockCommitment(c,{...base,lines:[{...line,quantity:'1.0000001'}]}),e=>e instanceof OfficialCommitmentError&&e.code==='INVALID_QUANTITY');assert.equal(c.calls.length,0);});
test('official commitment requires a future expiry and a bounded stable code',async()=>{const c=fakeClient();await assert.rejects(()=>createOfficialStockCommitment(c,{...base,reservationCode:'bad code',lines:[line]}),e=>e instanceof OfficialCommitmentError&&e.code==='INVALID_COMMITMENT');await assert.rejects(()=>createOfficialStockCommitment(c,{...base,expiresAt:'2020-01-01T00:00:00Z',lines:[line]}),e=>e instanceof OfficialCommitmentError&&e.code==='INVALID_EXPIRY');assert.equal(c.calls.length,0);});

function stockClient(commitments:any[]=[]){const calls:any[]=[];return {calls,async query(sql:string,values:any[]=[]){calls.push({sql,values});if(sql.includes('FROM crm.sepidyar_v1_sync_config'))return {rowCount:1,rows:[{documents:[],lines:[],balances:[{item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',tracing_ref:null,unit_title:'عدد',quantity:'10',item_code:'P-7',item_title:'کالای آزمایشی',stock_title:'انبار اصلی',fiscal_year_title:'1405'}],stock_read_at:new Date().toISOString(),fresh:true,commitments,now:new Date().toISOString()}]};if(sql.includes('INSERT INTO crm.official_stock_commitments'))return {rowCount:1,rows:[{id:values[0],quantity:values[11],status:'active'}]};return {rowCount:0,rows:[]};}} as any;}
test('canonical official stock projection subtracts direct CRM commitments exactly once',async()=>{const c=stockClient([{item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',tracing_ref:'',unit_title:'عدد',quantity:'3'}]);const result=await readOfficialInventory(c,binding);assert.equal(result.rows[0].physical,'10');assert.equal(result.rows[0].reserved,'3');assert.equal(result.rows[0].remaining,'7');});
test('canonical official stock projection blocks an overcommitted source balance',async()=>{const c=stockClient([{item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',tracing_ref:'',unit_title:'عدد',quantity:'11'}]);const result=await readOfficialInventory(c,binding);assert.equal(result.rows[0].remaining,null);assert.equal(result.rows[0].status,'unverified');});
test('atomic official commitment uses the shared projection and persists a CRM-only hold',async()=>{const c=stockClient([{item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',tracing_ref:'',unit_title:'عدد',quantity:'3'}]);const result=await createOfficialStockCommitment(c,{...base,reservationCode:'R-3',lines:[{...line,quantity:'5'}]});assert.equal(result.length,1);assert.equal(result[0].status,'active');assert.ok(c.calls.some(x=>x.sql.includes('pg_advisory_xact_lock')));assert.ok(c.calls.some(x=>x.sql.includes('INSERT INTO crm.official_stock_commitments')));});
test('atomic official commitment refuses demand beyond the shared available balance',async()=>{const c=stockClient([{item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',tracing_ref:'',unit_title:'عدد',quantity:'3'}]);await assert.rejects(()=>createOfficialStockCommitment(c,{...base,reservationCode:'R-4',lines:[{...line,quantity:'8'}]}),e=>e instanceof OfficialCommitmentError&&e.code==='INSUFFICIENT_OFFICIAL_STOCK');assert.equal(c.calls.some(x=>x.sql.includes('INSERT INTO crm.official_stock_commitments')),false);});

test('invoice fulfilment requires the exact source invoice, customer, fiscal year and stock line',async()=>{
 const calls:any[]=[];
 const client={calls,async query(sql:string,values:any[]=[]){
  calls.push({sql,values});
  if(sql.includes('FROM crm.official_stock_commitments')&&sql.includes('FOR UPDATE'))return {rows:[{id:'osc-1',status:'active',contact_id:'contact-1',item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',tracing_ref:'',unit_title:'عدد',quantity:'3',expires_at:new Date(Date.now()+3600000).toISOString()}],rowCount:1};
  if(sql.includes('FROM crm.sepidyar_v1_sales_documents'))return {rows:[{external_id:'9001',customer_party_ref:'55',fiscal_year_ref:'1',removed_from_source_at:null}],rowCount:1};
  if(sql.includes('FROM crm.sepidar_customer_links'))return {rows:[{contact_id:'contact-1',party:'55'}],rowCount:1};
  if(sql.includes("source_system='sepidyar_v1'"))return {rows:[],rowCount:0};
  if(sql.includes('SUM(quantity)')&&sql.includes('sepidyar_v1_sales_document_items'))return {rows:[{quantity:'5'}],rowCount:1};
  if(sql.includes('SUM(quantity)')&&sql.includes('official_stock_commitments'))return {rows:[{quantity:'1'}],rowCount:1};
  if(sql.includes("SET release_reason=$3,linked_document_resource='invoices'"))return {rows:[{id:'osc-1',status:'active',linked_document_resource:'invoices',linked_document_external_id:'9001'}],rowCount:1};
  return {rows:[],rowCount:1};
 }} as any;
 const {linkOfficialStockCommitmentToInvoice}=await import('../server/officialStockCommitmentService.ts');
 const result=await linkOfficialStockCommitmentToInvoice(client,{binding,id:'osc-1',invoiceExternalId:'9001',reason:'تطبیق با فاکتور ثبت‌شده',actorUserId:'reviewer'});
 assert.equal(result.status,'active');
 assert.equal(result.holdRemainsActive,true);
 assert.equal(result.linked_document_external_id,'9001');
 assert.ok(calls.some(x=>x.sql.includes('pg_advisory_xact_lock')&&String(x.values[0]).includes('official-invoice:')));
});
test('invoice fulfilment rejects a duplicate quantity allocation against the same invoice line',async()=>{
 const client={async query(sql:string,values:any[]=[]){
  if(sql.includes('FROM crm.official_stock_commitments')&&sql.includes('FOR UPDATE'))return {rows:[{id:'osc-2',status:'active',contact_id:'contact-1',item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',tracing_ref:'',unit_title:'عدد',quantity:'3',expires_at:new Date(Date.now()+3600000).toISOString()}],rowCount:1};
  if(sql.includes('FROM crm.sepidyar_v1_sales_documents'))return {rows:[{external_id:'9001',customer_party_ref:'55',fiscal_year_ref:'1',removed_from_source_at:null}],rowCount:1};
  if(sql.includes('FROM crm.sepidar_customer_links'))return {rows:[{contact_id:'contact-1',party:'55'}],rowCount:1};
  if(sql.includes("source_system='sepidyar_v1'"))return {rows:[],rowCount:0};
  if(sql.includes('SUM(quantity)')&&sql.includes('sepidyar_v1_sales_document_items'))return {rows:[{quantity:'5'}],rowCount:1};
  if(sql.includes('SUM(quantity)')&&sql.includes('official_stock_commitments'))return {rows:[{quantity:'3'}],rowCount:1};
  return {rows:[],rowCount:0};
 }} as any;
 const {linkOfficialStockCommitmentToInvoice}=await import('../server/officialStockCommitmentService.ts');
 await assert.rejects(()=>linkOfficialStockCommitmentToInvoice(client,{binding,id:'osc-2',invoiceExternalId:'9001',reason:'تطبیق فاکتور با سفارش'}),e=>e instanceof OfficialCommitmentError&&e.code==='INVOICE_LINE_QUANTITY_INSUFFICIENT');
});
