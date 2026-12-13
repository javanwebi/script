import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adoptedDatabase } from './adopted.fixture';
import { persistAdoptedUsers, writeAdoptedDocument } from '../../server/db/adopted';
import { adoptedOrders } from '../../server/db/adoptedCheckout';
import { createQuoteCheckout } from '../../server/db/quoteCheckout';
import { promoteVerifiedQuoteCheckout, type VerifiedCheckoutEvidence } from '../../server/db/quoteSettlement';
import { advanceQuoteFulfillment } from '../../server/db/quoteFulfillment';
import type { SqlClient } from '../../server/db/connection';

test('approved quote stays unpaid until verified settlement and reflects tracked dispatch only to its owner',async()=>{
 const db=await adoptedDatabase();
 const c=db as unknown as SqlClient;
 const tx=async<T>(run:()=>Promise<T>)=>{
   await db.exec('BEGIN');
   try{const result=await run();await db.exec('COMMIT');return result;}
   catch(error){await db.exec('ROLLBACK');throw error;}
 };
 const authUserId='11111111-1111-4111-8111-111111111111', otherId='22222222-2222-4222-8222-222222222222',
   carrier='33333333-3333-4333-8333-333333333333', serviceId='44444444-4444-4444-8444-444444444444',
   addressId='55555555-5555-4555-8555-555555555555', id='INQ-FULFILL', customerId='fixture-buyer';
 try{
   await db.exec('create schema crm');
   for(const name of ['0002_crm_shipping_catalog.sql','0003_crm_quote_checkout.sql','0004_crm_checkout_settlement.sql']){
     await db.exec(await readFile('crm/database/migrations/'+name,'utf8'));
   }
   await db.query('insert into auth.users(id,phone,phone_confirmed_at) values($1,$2,now()),($3,$4,now())',[authUserId,'989120000001',otherId,'989120000002']);
   await persistAdoptedUsers(c,[{id:customerId,authUserId,fullName:'Fixture buyer',role:'retail'}]);
   await db.query("insert into public.user_addresses(id,user_id,title,province,city,full_address) values($1,$2,'Factory','Yazd','Yazd','Testing address')",[addressId,authUserId]);
   await db.query("insert into crm.shipping_carriers(id,name,active,updated_by) values($1,'Carrier fixture',true,'tester')",[carrier]);
   await db.query("insert into crm.shipping_services(id,carrier_id,name,fee_mode,fee_toman,active,updated_by) values($1,$2,'Fixture freight','fixed',100,true,'tester')",[serviceId,carrier]);
   const line={sku:'SKU-44',title:'Fixture part',unit:'عدد',quantity:2,unitPrice:500,totalAmount:1000};
   const document={source:'sepidar',type:'proforma',id:'PRO-44',number:'44',relatedInquiryReference:id,currency:'IRR',subtotal:1000,taxAmount:100,totalAmount:1100,dueDate:new Date(Date.now()+86400000).toISOString(),lines:[line]};
   await tx(()=>writeAdoptedDocument(c,'atlas_admin_inquiries_v1',[{
     id,customerId,customerName:'Fixture buyer',status:'approved',customerDecision:'accepted',
     revision:2,productCode:line.sku,productName:line.title,requestedQty:line.quantity,items:[{...line,productCode:line.sku}],
     sepidarDocument:document,crmPaymentPolicy:{methods:['online']},
   }],'global'));
   const input={inquiryId:id,quoteRevision:2,addressId,serviceId,shippingRevision:1,carrierRevision:1,paymentMethod:'online'} as const;
   await assert.rejects(tx(()=>createQuoteCheckout(c,{id:'different',authUserId},input)),error=>(error as any).status===404);
   const request=await tx(()=>createQuoteCheckout(c,{id:customerId,authUserId},input));
   assert.equal(request.checkout.paymentStatus,'awaiting_gateway');
   assert.equal(request.checkout.finalAmount,'2100');
   assert.deepEqual(await adoptedOrders(c,authUserId),[]);
   const providerFixture: VerifiedCheckoutEvidence={checkoutId:request.checkout.id,method:'online',source:'verified_gateway',
     reference:'TEST-GATEWAY-RECEIPT-1',currency:'IRR',amount:2100,verifiedAt:new Date().toISOString()};
   await assert.rejects(tx(()=>promoteVerifiedQuoteCheckout(c,{...providerFixture,amount:2099})));
   assert.deepEqual(await adoptedOrders(c,authUserId),[]);
   const {orderId}=await tx(()=>promoteVerifiedQuoteCheckout(c,providerFixture));
   assert.deepEqual(await tx(()=>promoteVerifiedQuoteCheckout(c,providerFixture)),{orderId,duplicate:true});
   const paid=(await adoptedOrders(c,authUserId))[0];
   assert.equal(paid.paymentStatus,'paid');
   assert.equal(paid.status,'processing');
   await tx(()=>advanceQuoteFulfillment(c,orderId,{stage:'preparing',expectedStage:'confirmed'},'Fixture warehouse'));
   const dispatch={stage:'shipped',expectedStage:'packing',trackingCode:'FIXTURE-TRACK-44'} as const;
   await assert.rejects(tx(()=>advanceQuoteFulfillment(c,orderId,dispatch,'Fixture warehouse')),/فاکتور رسمی/);
   assert.equal((await adoptedOrders(c,authUserId))[0].trackingNumber,null);
   // Independent trusted invoice verification is represented by a fixture, not a live Sepidar call.
   await db.query("update public.orders set metadata=metadata || '{\"invoiceWorkflow\":\"sepidar_invoice_verified\",\"sepidarInvoiceId\":\"TEST-INV-44\"}'::jsonb where id=$1",[orderId]);
   await tx(()=>advanceQuoteFulfillment(c,orderId,dispatch,'Fixture warehouse'));
   await tx(()=>advanceQuoteFulfillment(c,orderId,{stage:'delivered',expectedStage:'shipped'},'Fixture warehouse'));
   assert.deepEqual(await adoptedOrders(c,otherId),[]);
   const delivered=(await adoptedOrders(c,authUserId))[0];
   assert.equal(delivered.status,'delivered');
   assert.equal(delivered.trackingNumber,'FIXTURE-TRACK-44');
   assert.equal(delivered.paymentStatus,'paid');
   assert.equal((await db.query("select count(*)::int as n from public.order_shipments where order_id=$1",[orderId])).rows[0].n,1);
 }finally{await db.close();}
});
