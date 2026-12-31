import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAvailableSalesCycleActions,
  SALES_CYCLE_TRANSITIONS,
  type ProformaStatus,
} from '../src/components/modules/SalesCycleFlow.tsx';

test('staff actions are limited to transitions with an implemented handler', () => {
  const wired = new Set([
    'create_draft',
    'send_proforma',
    'complete_payment',
    'issue_final_invoice',
    'renew_proforma',
  ]);
  for (const transitions of Object.values(SALES_CYCLE_TRANSITIONS)) {
    for (const action of transitions) {
      assert.ok(wired.has(action.id), `unwired action exposed: ${action.id}`);
    }
  }
});

test('sales roles can prepare and send drafts but cannot approve customer acceptance or payment', () => {
  assert.deepEqual(
    getAvailableSalesCycleActions('proforma_draft', ['sales_rep']).map((action) => action.id),
    ['send_proforma'],
  );
  assert.deepEqual(getAvailableSalesCycleActions('proforma_sent', ['sales_rep']), []);
  assert.deepEqual(getAvailableSalesCycleActions('customer_approved', ['sales_rep']), []);
});

test('finance roles own payment confirmation and final invoice issuance', () => {
  assert.deepEqual(
    getAvailableSalesCycleActions('customer_approved', ['finance_manager']).map((action) => action.id),
    ['complete_payment'],
  );
  assert.deepEqual(
    getAvailableSalesCycleActions('payment_completed', ['accounting']).map((action) => action.id),
    ['issue_final_invoice'],
  );
});

test('unrelated roles receive no financial or sales actions', () => {
  const statuses: ProformaStatus[] = [
    'inquiry_new',
    'proforma_draft',
    'proforma_sent',
    'customer_approved',
    'payment_completed',
    'final_invoice_issued',
    'expired',
    'rejected',
    'revision_requested',
  ];
  for (const status of statuses) {
    assert.deepEqual(getAvailableSalesCycleActions(status, ['warehouse']), []);
  }
});
