import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutAmounts,parseQuoteCheckoutInput } from '../server/db/quoteCheckout';
const input={inquiryId:'q-1',quoteRevision:2,addressId:'a-1',serviceId:'00000000-0000-4000-8000-000000000001',shippingRevision:1,carrierRevision:1,paymentMethod:'online'};
test('checkout rejects browser amounts and invalid or missing revisions',()=>{
 assert.ok(parseQuoteCheckoutInput(input));
 for(const patch of [{finalAmount:1},{quoteRevision:0},{shippingRevision:1.5},{carrierRevision:undefined},{paymentMethod:'paid'},{serviceId:'freight'}])assert.equal(parseQuoteCheckoutInput({...input,...patch}),null);
 for(const method of ['credit','check'])assert.ok(parseQuoteCheckoutInput({...input,paymentMethod:method}));
});
test('checkout preserves exact source currency and distinguishes collect shipping',()=>{
 assert.deepEqual(checkoutAmounts(1101,'IRR',123,'fixed'),{shipping:1230,total:2331});
 assert.deepEqual(checkoutAmounts(1101,'TOMAN',123,'fixed'),{shipping:123,total:1224});
 assert.deepEqual(checkoutAmounts(1101,'IRR',0,'collect'),{shipping:0,total:1101});
 assert.throws(()=>checkoutAmounts(1101,'IRR',1,'collect'));
 assert.throws(()=>checkoutAmounts(Number.MAX_SAFE_INTEGER,'IRR',1,'fixed'));
 assert.throws(()=>checkoutAmounts(0,'IRR',0,'fixed'));
});
