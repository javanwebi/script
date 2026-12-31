import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAvailableActionIds, normalizeSalesCycleRoles } from '../src/utils/salesCyclePolicy.ts';

const actions = [
  { id: 'send_proforma', requires: ['sales'] },
  { id: 'complete_payment', requires: ['finance'] },
  { id: 'issue_final_invoice', requires: ['finance'] },
  { id: 'approve_customer_quote', requires: ['customer'] },
  { id: 'admin_override', requires: ['admin'] },
];

test('sales role aliases normalize and can only send prepared proformas', () => {
  assert.deepEqual(getAvailableActionIds(actions, ['sales_rep']), ['send_proforma']);
  assert.deepEqual(getAvailableActionIds(actions, ['seller']), ['send_proforma']);
  assert.deepEqual(getAvailableActionIds(actions, ['sales_manager']), ['send_proforma']);
});

test('finance and accounting aliases own payment and final invoice actions', () => {
  assert.deepEqual(getAvailableActionIds(actions, ['finance_manager']), ['complete_payment', 'issue_final_invoice']);
  assert.deepEqual(getAvailableActionIds(actions, ['accounting']), ['complete_payment', 'issue_final_invoice']);
});

test('customer and admin permissions remain distinct from staff finance and sales actions', () => {
  assert.deepEqual(getAvailableActionIds(actions, ['customer']), ['approve_customer_quote']);
  assert.deepEqual(getAvailableActionIds(actions, ['admin']), ['admin_override']);
  assert.deepEqual(getAvailableActionIds(actions, ['super_admin']), ['admin_override']);
});

test('unknown and warehouse roles receive no sales-cycle actions', () => {
  assert.deepEqual(getAvailableActionIds(actions, ['warehouse']), []);
  assert.deepEqual(getAvailableActionIds(actions, ['unknown_role']), []);
  assert.deepEqual(normalizeSalesCycleRoles([]), new Set());
});
