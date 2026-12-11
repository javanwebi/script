import test from 'node:test';
import assert from 'node:assert/strict';
import type { ContactRecord } from '../server/db.ts';
import { applySepidarCustomerLedger } from '../server/sepidarCustomerLink.ts';

test('refreshing a Sepidar ledger does not replace the CRM-managed price grade', () => {
  const local = {
    accountingCode: 'old', priceListId: 'site-wholesale', gradeCode: 'B',
    paymentProfile: {notes:'staff note'}, updatedAt:'old',
  } as ContactRecord;
  applySepidarCustomerLedger(local, {
    id:'remote', customerCode:'ledger-42', name:'Company',
    isActive:true, priceListCode:'SEPIDAR-GRADE', currentDebt:12, asOf:'test',
    paymentProfile:{allowedMethods:['cash','credit'],defaultMethod:'credit',creditLimit:500},
  }, 'synced');
  assert.equal(local.accountingCode,'ledger-42');
  assert.equal(local.commercialDataStatus,'linked');
  assert.equal(local.currentDebt,12);
  assert.equal(local.paymentProfile.defaultMethod,'credit');
  assert.equal(local.paymentProfile.notes,'staff note');
  assert.equal(local.priceListId,'site-wholesale');
  assert.equal(local.gradeCode,'B');
});
