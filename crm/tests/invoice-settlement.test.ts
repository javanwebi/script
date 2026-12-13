import test from 'node:test';
import assert from 'node:assert/strict';
import { invoiceSettlement } from '../server/invoiceSettlement.ts';

const inv = { id: 'invoice-1', contactId: 'customer-1', payableAmount: 1000, currency: 'TOMAN' as const };
const leg = (id: string, method: 'cash' | 'credit' | 'check', amount: number, chequeNo?: string) =>
  ({ id, method, amount, chequeNo, status: 'verified' as const });
const mixed = {
  id: 'p-1', contactId: inv.contactId, invoiceId: inv.id, currency: inv.currency, dataSource: 'crm_manual' as const,
  verificationStatus: 'approved' as const, amount: 1000, legs: [leg('a', 'cash', 400), leg('b', 'check', 600, 'ref-1')],
};
const cheque = { id: 'ch-1', paymentId: mixed.id, contactId: inv.contactId, currency: inv.currency,
  kind: 'cheque' as const, chequeNumber: 'ref-1', amount: 600, status: 'pending' as const };

test('verified mixed payment counts only received cash until the linked cheque clears', () => {
  const pending = invoiceSettlement(inv, [mixed], [cheque]);
  assert.deepEqual([pending.status, pending.received, pending.outstanding, pending.pendingCheque],
    ['partially_received', 400, 600, 600]);
  const cleared = invoiceSettlement(inv, [mixed], [{ ...cheque, status: 'cleared' }]);
  assert.deepEqual([cleared.status, cleared.received, cleared.outstanding], ['settled', 1000, 0]);
  const bounced = invoiceSettlement(inv, [mixed], [{ ...cheque, status: 'bounced' }]);
  assert.deepEqual([bounced.status, bounced.received, bounced.outstanding, bounced.pendingCheque],
    ['partially_received', 400, 600, 0]);
});

test('approved credit never counts as received', () => {
  const row = invoiceSettlement(inv, [{ ...mixed, legs: [leg('a', 'credit', 1000)] }], []);
  assert.deepEqual([row.status, row.received, row.outstanding, row.approvedCredit], ['credit_outstanding', 0, 1000, 1000]);
});

test('does not cross invoice IDs, customers or currencies', () => {
  for (const mismatch of [{ invoiceId: 'other' }, { contactId: 'other' }, { currency: 'IRR' as const }]) {
    const row = invoiceSettlement(inv, [{ ...mixed, ...mismatch }], [{ ...cheque, status: 'cleared' }]);
    assert.deepEqual([row.status, row.received, row.outstanding], ['unverified', 0, null]);
  }
});

test('duplicates, bad splits and unapproved payments cannot settle an invoice', () => {
  for (const payments of [[mixed, mixed], [{ ...mixed, amount: 999 }], [{ ...mixed, verificationStatus: 'pending' as const }]]) {
    assert.equal(invoiceSettlement(inv, payments, []).status, 'unverified');
  }
  const wrong = { ...cheque, status: 'cleared' as const };
  assert.equal(invoiceSettlement(inv, [mixed], [wrong, { ...wrong, id: 'ch-2' }]).received, 400);
});

