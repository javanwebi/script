import test from 'node:test';
import assert from 'node:assert/strict';
import {projectOfficialQuotationStock,projectOfficialInventory} from '../shared/officialQuotationStock.ts';
const now=Date.parse('2026-12-31T12:00:00Z');
const q=(id:string,at:string,extra={})=>({resource:'quotations',external_id:id,customer_party_ref:'42',fiscal_year_ref:'1',creation_date:at,expiration_date:'2027-01-01',closed:false,...extra});
const line=(doc:string,id:string,quantity:string,extra={})=>({resource:'quotations',document_external_id:doc,external_id:id,item_ref:'7',stock_ref:'2',unit_title:'عدد',quantity,...extra});
const b=(quantity:string)=>({item_ref:'7',warehouse_ref:'2',fiscal_year_ref:'1',unit_title:'عدد',quantity});
const inv={resource:'invoices',external_id:'9',quotation_ref:'1',customer_party_ref:'42',fiscal_year_ref:'1',creation_date:'2026-12-31T10:00:00Z'};
const il=(quantity:string,extra={})=>({...line('9','90',quantity),resource:'invoices',quotation_item_ref:'11',...extra});
const a=q('1','2026-12-30T08:00:00Z'),c=q('2','2026-12-30T09:00:00Z');
const run=(documents:any[],lines:any[],balances:any[],extra={})=>projectOfficialQuotationStock({documents,lines,balances,now,fresh:true,stockReadAt:'2026-12-31T11:00:00Z',...extra});
test('first valid quote keeps priority, later quote cannot oversell',()=>{
 const result=run([c,a],[line('2','22','8'),line('1','11','6')],[b('10')]);
 assert.equal(result.get('1')?.status,'reserved');assert.equal(result.get('2')?.status,'shortage');
 assert.equal(result.get('2')?.items[0].available,'4');
});
test('returning customers with prior Sepidar invoices receive priority before new customers',()=>{
 const returning=q('1','2026-12-30T09:00:00Z',{customer_party_ref:'42'});
 const firstTime=q('2','2026-12-30T08:00:00Z',{customer_party_ref:'99'});
 const historicalInvoice={resource:'invoices',external_id:'77',quotation_ref:'old-quote',customer_party_ref:'42',fiscal_year_ref:'1',creation_date:'2026-12-20T08:00:00Z'};
 const r=run([firstTime,returning,historicalInvoice],[line('1','11','8'),line('2','22','8')],[b('10')]);
 assert.equal(r.get('1')?.status,'reserved');
 assert.equal(r.get('2')?.status,'shortage');
});

test('expiry releases prior hold; approved quote retains it',()=>{
 const expired={...a,expiration_date:'2026-12-30'};
 let r=run([expired,c],[line('1','11','6'),line('2','22','8')],[b('10')]);
 assert.equal(r.get('1')?.status,'expired');assert.equal(r.get('2')?.status,'reserved');
 r=run([{...expired,delivery_status:'approved'},c],[line('1','11','6'),line('2','22','8')],[b('10')]);
 assert.equal(r.get('2')?.status,'shortage');
});
test('exact invoice observed after stock change releases only invoiced quantity',()=>{
 const r=run([a,c,inv],[line('1','11','6'),line('2','22','4'),il('6')],[b('4')]);
 assert.equal(r.get('1')?.status,'converted');assert.equal(r.get('2')?.status,'reserved');
 const partial=run([a,c,inv],[line('1','11','6'),line('2','22','4'),il('3')],[b('7')]);
 assert.equal(partial.get('1')?.items[0].reserved,'3');assert.equal(partial.get('2')?.status,'reserved');
});
test('invoice newer than inventory observation cannot release stock',()=>{
 const r=run([a,c,inv],[line('1','11','6'),line('2','22','4'),il('6')],[b('10')],{stockReadAt:'2026-12-31T09:00:00Z'});
 assert.equal(r.get('1')?.status,'unverified');assert.equal(r.get('2')?.status,'unverified');
});
test('ambiguous unit, missing line link and stale source fail closed',()=>{
 for(const r of [
  run([a,c],[line('1','11','6',{unit_title:'متر'}),line('2','22','4')],[b('10')]),
  run([a,c,inv],[line('1','11','6'),line('2','22','4'),il('6',{quotation_item_ref:null})],[b('4')]),
  run([a,c],[line('1','11','6'),line('2','22','4')],[b('10')],{fresh:false})
 ])assert.equal(r.get('2')?.status,'unverified');
});
test('fractional stock never rounded up and repeated lines combine',()=>{
 const r=run([a,c],[line('1','11','0.1'),line('1','12','0.2'),line('2','22','0.1')],[b('0.299999')]);
 assert.equal(r.get('1')?.status,'shortage');assert.equal(r.get('1')?.items[0].required,'0.3');assert.equal(r.get('2')?.items[0].available,'0');
});
test('unknown validity cannot quietly release a competing reservation',()=>{
 const r=run([{...a,expiration_date:null},c],[line('1','11','6'),line('2','22','4')],[b('10')]);
 assert.equal(r.get('1')?.status,'unverified');assert.equal(r.get('2')?.status,'unverified');
});

test('warehouse projection uses same reservation and exposes no sellable amount when stale',()=>{
 const input={documents:[a,c],lines:[line('1','11','6'),line('2','22','2')],balances:[{...b('10'),item_code:'B-7',stock_title:'انبار اصلی'}],now,fresh:true,stockReadAt:'2026-12-31T11:00:00Z'};
 const r=projectOfficialInventory(input);
 assert.equal(r.decisions.get('1')?.status,'reserved');
 assert.deepEqual([r.rows[0].physical,r.rows[0].reserved,r.rows[0].remaining],['10','8','2']);
 assert.equal(r.rows[0].code,'B-7');
 assert.equal(projectOfficialInventory({...input,fresh:false}).rows[0].remaining,null);
});
test('an active quotation missing all lines prevents confident stock and competing sending',()=>{
 const r=projectOfficialInventory({documents:[a,c],lines:[line('2','22','2')],balances:[b('10')],now,fresh:true,stockReadAt:'2026-12-31T11:00:00Z'});
 assert.equal(r.decisions.get('2')?.status,'unverified');
 assert.equal(r.rows[0].remaining,null);
});
test('fiscal years and warehouses are separate, never added into current balance',()=>{
 const r=projectOfficialInventory({documents:[a],lines:[line('1','11','6')],balances:[b('10'),{...b('99'),fiscal_year_ref:'2'},{...b('8'),warehouse_ref:'3'}],now,fresh:true,stockReadAt:'2026-12-31T11:00:00Z'});
 assert.deepEqual(r.rows.map(x=>x.remaining),['4','99','8']);
});
