import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuotePaymentPolicy, sameQuotePaymentPolicy } from '../server/quotePaymentPolicy.ts';

test('online cash is always available, without noncash days', () => {
  assert.deepEqual(parseQuotePaymentPolicy({methods:['online']}), {methods:['online'],creditDays:null,checkDays:null});
  assert.equal(parseQuotePaymentPolicy({methods:['credit'],creditDays:30}), null);
  assert.equal(parseQuotePaymentPolicy({methods:['check'],checkDays:30}), null);
});
test('credit and cheque require independently selected valid terms', () => {
  assert.deepEqual(parseQuotePaymentPolicy({methods:['check','online','credit'],creditDays:30,checkDays:90}),
    {methods:['online','credit','check'],creditDays:30,checkDays:90});
  for (const v of [0,-1,366,1.5,'30',null,undefined]) {
    assert.equal(parseQuotePaymentPolicy({methods:['online','credit'],creditDays:v}),null);
    assert.equal(parseQuotePaymentPolicy({methods:['online','check'],checkDays:v}),null);
  }
  for (const input of [{methods:['online','online']},{methods:['online','transfer']},{methods:['online'],creditDays:30},{methods:['online'],amount:1},null,[]])
    assert.equal(parseQuotePaymentPolicy(input),null);
});
test('publication idempotency includes the normalized payment terms', () => {
  assert.equal(sameQuotePaymentPolicy({methods:['credit','online'],creditDays:30},{methods:['online','credit'],creditDays:30}),true);
  assert.equal(sameQuotePaymentPolicy({methods:['online','credit'],creditDays:30},{methods:['online','credit'],creditDays:60}),false);
  assert.equal(sameQuotePaymentPolicy(null,null),false);
});
