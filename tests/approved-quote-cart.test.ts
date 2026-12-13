import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedQuoteCart } from '../src/utils/approvedQuoteCart';
const now = Date.parse('2026-12-09T12:00:00Z');
const fixture = () => ({
  id:'request-1',customerId:'customer-1',status:'approved',customerDecision:'accepted',
  crmPaymentPolicy:{methods:['online','credit'],creditDays:30,checkDays:null},
  sepidarDocument:{id:'document-1',number:'111',source:'sepidar',type:'proforma',relatedInquiryReference:'request-1',currency:'IRR',dueDate:'2026-12-10',subtotal:1001,taxAmount:100,totalAmount:1101,
    lines:[{sku:'SKU-1',title:'belt',unit:'عدد',quantity:2,unitPrice:501,totalAmount:1001}]}
});
test('accepted official quote preserves source amounts without currency rounding',()=>{
  const result=approvedQuoteCart(fixture(),'customer-1',now);
  assert.ok(result);
  assert.equal(result.document.currency,'IRR');
  assert.equal(result.document.totalAmount,1101);
  assert.equal(result.document.lines[0].totalAmount,1001);
  assert.deepEqual(result.policy.methods,['online','credit']);
});
test('wrong customer, missing policy, expired or unapproved document cannot enter cart',()=>{
  assert.equal(approvedQuoteCart(fixture(),'other',now),null);
  for (const patch of [{status:'answered'},{convertedOrderId:'order-1'},{crmPaymentPolicy:null},{customerDecision:'rejected'}]){
    assert.equal(approvedQuoteCart({...fixture(),...patch},'customer-1',now),null);
  }
  const q=fixture();q.sepidarDocument.dueDate='2026-12-08';
  assert.equal(approvedQuoteCart(q,'customer-1',now),null);
});
test('mismatched references, invalid amounts and missing lines fail closed',()=>{
  for (const patch of [{relatedInquiryReference:'other'},{totalAmount:1100},{subtotal:1000},{lines:[]},{currency:'USD'}]) {
    const q=fixture();
    assert.equal(approvedQuoteCart({...q,sepidarDocument:{...q.sepidarDocument,...patch}},'customer-1',now),null);
  }
});
