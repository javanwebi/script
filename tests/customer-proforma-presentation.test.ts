import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCustomerProforma } from '../src/utils/customerProformaPresentation';

const now = Date.parse('2026-12-11T19:00:00Z');
const document = {source:'sepidar', type:'proforma', id:'sep-1', customerCode:'ledger-1',
  currency:'IRR', relatedInquiryReference:'site-1', dueDate:'2026-12-11'};
const quote = {id:'site-1', customerId:'customer-1', status:'answered', sepidarDocument:document};

test('a document only appears for the exact published request and signed-in customer', () => {
  assert.equal(resolveCustomerProforma(quote, 'customer-1', now).actionable, true);
  assert.equal(resolveCustomerProforma(quote, 'customer-2', now).document, null);
  assert.equal(resolveCustomerProforma(quote, undefined, now).document, null);
  assert.equal(resolveCustomerProforma({...quote, id:'other-request'}, 'customer-1', now).document, null);
  assert.equal(resolveCustomerProforma({...quote, status:'pending'}, 'customer-1', now).document, null);
  assert.equal(resolveCustomerProforma({...quote, sepidarDocument:{...document, source:'local'}}, 'customer-1', now).document, null);
});

test('missing and expired validity make the quote non-actionable without hiding its official record', () => {
  const noValidity = resolveCustomerProforma({...quote, status:'approved', sepidarDocument:{...document, dueDate:''}}, 'customer-1', now);
  assert.equal(noValidity.status, 'awaiting_validity');
  assert.equal(noValidity.actionable, false);
  assert.equal(noValidity.document?.id, 'sep-1');
  const expired = resolveCustomerProforma(quote, 'customer-1', Date.parse('2026-12-11T20:30:00Z'));
  assert.equal(expired.status, 'expired');
  assert.equal(expired.actionable, false);
  assert.equal(expired.document?.id, 'sep-1');
});
