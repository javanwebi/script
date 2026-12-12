import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFulfillmentInput,assertFulfillmentAllowed} from '../server/db/quoteFulfillment';
test('shipment requires a nonempty tracking code and the preceding stage',()=>{
 assert.equal(parseFulfillmentInput({stage:'shipped',expectedStage:'confirmed',trackingCode:'T1'}),null);
 assert.equal(parseFulfillmentInput({stage:'shipped',expectedStage:'packing',trackingCode:' '}),null);
 assert.equal(parseFulfillmentInput({stage:'delivered',expectedStage:'packing'}),null);
 assert.deepEqual(parseFulfillmentInput({stage:'shipped',expectedStage:'packing',trackingCode:' T1 '}),{stage:'shipped',expectedStage:'packing',trackingCode:'T1'});
});
test('dispatch requires matching verified invoice and financial authorization',()=>{
 const input={stage:'shipped',expectedStage:'packing',trackingCode:'T1'} as const;
 const settlement={checkout_id:'q1',method:'online'};
 const order={status:'packing',payment_method:'online',payment_status:'paid',metadata:{quoteCheckoutId:'q1',invoiceWorkflow:'sepidar_invoice_verified',sepidarInvoiceId:'i1'}};
 assert.doesNotThrow(()=>assertFulfillmentAllowed(order,settlement,input));
 for(const patch of [{payment_status:'refunded'},{payment_status:'pending_review'},{metadata:{...order.metadata,sepidarInvoiceId:null}},{metadata:{...order.metadata,invoiceWorkflow:'awaiting_sepidar_invoice'}},{status:'confirmed'}])assert.throws(()=>assertFulfillmentAllowed({...order,...patch},settlement,input));
 assert.throws(()=>assertFulfillmentAllowed(order,{...settlement,checkout_id:'q2'},input));
});
