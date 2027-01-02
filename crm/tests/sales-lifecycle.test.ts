import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactPaymentAmount, isProformaExpired, orderFinancialStatus, rialValue, sumRialValues, verifiedPaymentTotal } from '../server/salesLifecycle.ts';
import { orderFinancialEvidence } from '../server/orderFinancialEvidence.ts';
import type { PaymentRecord } from '../server/db.ts';

test('exact 24-hour validity overrides stale date-only fields and fails closed on invalid timestamps', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  const quote = { status: 'customer_approved' as const, validUntilJalali: '1300/01/01', priceValidityDate: '2026-12-29T10:00:01Z' };
  assert.equal(isProformaExpired(quote, now), false);
  assert.equal(isProformaExpired({ ...quote, priceValidityDate: now.toISOString() }, now), true);
  assert.equal(isProformaExpired({ ...quote, priceValidityDate: 'invalid' }, now), true);
  assert.equal(isProformaExpired({ ...quote, priceValidityDate: undefined }, now), true);
});

test('full settlement requires exact positive evidence, ignores pending and rejected amounts and does not round up currency conversions', () => {
  for (const invalid of [undefined, null, '', true, 0, -1, 0.1, Infinity, NaN]) assert.equal(exactPaymentAmount(invalid), null);
  assert.equal(exactPaymentAmount('100'), 100);
  assert.equal(rialValue(100, 'TOMAN'), 1000);
  assert.equal(rialValue(99, 'IRR'), 99);
  const rows = [
    { amount: 99, currency: 'IRR', verificationStatus: 'approved', contactId: 'a' },
    { amount: 1, currency: 'TOMAN', verificationStatus: 'pending', contactId: 'a' },
    { amount: 100, currency: 'IRR', verificationStatus: 'rejected', contactId: 'a' },
    { amount: 100, currency: 'IRR', verificationStatus: 'approved', contactId: 'b' },
  ] as PaymentRecord[];
  const total = verifiedPaymentTotal(rows, p => p.contactId === 'a');
  assert.equal(total, 99);
  assert.equal(orderFinancialStatus({ payableAmount: 10, currency: 'TOMAN' }, total), 'partially_paid');
  assert.equal(orderFinancialStatus({ payableAmount: 10, currency: 'TOMAN' }, total + 1), 'paid');
  assert.equal(orderFinancialStatus({ payableAmount: 11, currency: 'TOMAN' }, total + 1), 'partially_paid');
});

test('financial evidence sums large approved payments and credit reservations without numeric overflow',()=>{
 const rows=[
  {amount:Number.MAX_SAFE_INTEGER,currency:'IRR',verificationStatus:'approved',contactId:'contact-a',orderId:'order-a'},
  {amount:Number.MAX_SAFE_INTEGER,currency:'IRR',verificationStatus:'approved',contactId:'contact-a',orderId:'order-a'},
 ] as PaymentRecord[];
 assert.equal(verifiedPaymentTotal(rows,p=>p.contactId==='contact-a'),Number.MAX_SAFE_INTEGER);
 assert.equal(sumRialValues([Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER]),Number.MAX_SAFE_INTEGER);
 const evidence=orderFinancialEvidence(
  {id:'order-a',contactId:'contact-a',payableAmount:Number.MAX_SAFE_INTEGER,currency:'IRR'} as any,
  [],
  [
   {orderId:'order-a',status:'reserved',amount:Number.MAX_SAFE_INTEGER,currency:'IRR'},
   {orderId:'order-a',status:'reserved',amount:Number.MAX_SAFE_INTEGER,currency:'IRR'},
  ] as any
 );
 assert.equal(evidence.reservedCreditRials,Number.MAX_SAFE_INTEGER);
 assert.equal(evidence.payableRials,Number.MAX_SAFE_INTEGER);
});
