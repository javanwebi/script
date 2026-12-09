import test from 'node:test';
import assert from 'node:assert/strict';
import {assertVerifiedCheckoutEvidence,promoteVerifiedQuoteCheckout,type VerifiedCheckoutEvidence} from '../server/db/quoteSettlement';
import type {SqlClient} from '../server/db/connection';
const id='00000000-0000-4000-8000-000000000001';
const row={id,payment_method:'online',final_amount:'1101',currency:'IRR',created_at:'2026-12-09T10:00:00Z'};
const evidence:VerifiedCheckoutEvidence={checkoutId:id,method:'online',source:'verified_gateway',reference:'bank-ref-1',amount:1101,currency:'IRR',verifiedAt:'2026-12-09T10:01:00Z'};
const now=Date.parse('2026-12-09T10:02:00Z');
test('trusted settlement must match checkout amount, currency, method, reference and time',()=>{
 assert.doesNotThrow(()=>assertVerifiedCheckoutEvidence(row,evidence,now));
 for(const patch of [{amount:1100},{currency:'TOMAN'},{method:'check'},{source:'verified_credit'},{reference:''},{reference:' bank-ref-1 '},{verifiedAt:'2026-12-09T09:00:00Z'},{verifiedAt:'2026-12-10T00:00:00Z'}]){
  assert.throws(()=>assertVerifiedCheckoutEvidence(row,{...evidence,...patch} as VerifiedCheckoutEvidence,now));
 }
});
test('credit and cheque must carry their own authorization rather than cash evidence',()=>{
 for(const method of ['credit','check'] as const){
  assert.throws(()=>assertVerifiedCheckoutEvidence({...row,payment_method:method},{...evidence,method},now));
  assert.doesNotThrow(()=>assertVerifiedCheckoutEvidence({...row,payment_method:method},{...evidence,method,source:method==='credit'?'verified_credit':'verified_check'},now));
 }
});
test('a repeated identical settlement returns existing order without further writes',async()=>{
 const statements:string[]=[];
 const liveEvidence={...evidence,verifiedAt:new Date(Date.now()-1000).toISOString()};
 const liveRow={...row,created_at:new Date(Date.now()-2000).toISOString()};
 const client={query:async(sql:string)=>{statements.push(sql);if(sql.includes('SELECT inquiry_id'))return {rows:[{inquiry_id:'q-1'}],rowCount:1};
 if(sql.includes('FROM crm.quote_checkout_requests WHERE id=$1 FOR UPDATE'))return {rows:[{...liveRow,auth_user_id:'u-1'}],rowCount:1};
 if(sql.includes('FROM crm.quote_checkout_settlements'))return {rows:[{...liveEvidence,order_id:'order-1'}],rowCount:1};
 if(sql.includes('FROM public.orders'))return {rows:[{id:'order-1'}],rowCount:1};
 return {rows:[],rowCount:0};}} as unknown as SqlClient;
 assert.deepEqual(await promoteVerifiedQuoteCheckout(client,liveEvidence),{orderId:'order-1',duplicate:true});
 assert.ok(statements.every(s=>!/^\s*(insert|update|delete)/i.test(s)));
});
