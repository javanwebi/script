import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateOrderStatusTransition, hasFinancialClearance, type OrderWorkflowOrder } from '../server/orderWorkflow.ts';

const base = (over: Partial<OrderWorkflowOrder> = {}): OrderWorkflowOrder => ({
  status: 'draft',
  financialStatus: 'paid',
  supplyStatus: 'ready',
  shippingStatus: 'not_shipped',
  items: [{ quantity: 2, shippedQuantity: 0 }],
  ...over,
});
const cashOnly = { paymentProfile: { allowedMethods: ['cash'], creditLimit: 0 } };
const creditCustomer = { paymentProfile: { allowedMethods: ['cash', 'credit'], creditLimit: 500 } };
const run = (order: OrderWorkflowOrder, next: unknown, extra: { contact?: any; hasActiveShipments?: boolean } = {}) =>
  validateOrderStatusTransition({ order, contact: extra.contact ?? cashOnly, hasActiveShipments: extra.hasActiveShipments ?? false }, next);

test('rejects unknown status values with 422', () => {
  const r = run(base(), 'shipped_out');
  assert.equal(r.ok, false);
  assert.equal((r as any).httpStatus, 422);
  assert.equal((r as any).code, 'ORDER_STATUS_INVALID');
});

test('same-status update is a no-op', () => {
  assert.deepEqual(run(base({ status: 'confirmed' }), 'confirmed'), { ok: true, unchanged: true });
});

test('forbidden edges are rejected with 409 ORDER_TRANSITION_INVALID', () => {
  const r = run(base({ status: 'draft' }), 'in_progress');
  assert.equal((r as any).code, 'ORDER_TRANSITION_INVALID');
  assert.equal((r as any).httpStatus, 409);
  assert.equal((run(base({ status: 'cancelled' }), 'draft') as any).code, 'ORDER_TRANSITION_INVALID');
  assert.equal((run(base({ status: 'in_progress' }), 'returned') as any).code, 'ORDER_TRANSITION_INVALID');
});

test('confirming an unpaid order is blocked for a cash-only customer', () => {
  const r = run(base({ financialStatus: 'unpaid' }), 'confirmed');
  assert.equal((r as any).code, 'ORDER_FINANCIAL_CLEARANCE_REQUIRED');
});

test('a credit-policy customer may be confirmed with partial payment (no universal cash rule)', () => {
  const r = run(base({ financialStatus: 'partially_paid' }), 'confirmed', { contact: creditCustomer });
  assert.deepEqual(r, { ok: true, unchanged: false });
  assert.equal((run(base({ financialStatus: 'partially_paid' }), 'confirmed') as any).code, 'ORDER_FINANCIAL_CLEARANCE_REQUIRED');
});

test('approved credit clears the order without cash', () => {
  assert.equal(hasFinancialClearance(base({ financialStatus: 'credit_approved' }), cashOnly), true);
});

test('starting processing requires warehouse preparation; preparation is not dispatch authority', () => {
  const notReady = run(base({ status: 'confirmed', supplyStatus: 'checking' }), 'in_progress');
  assert.equal((notReady as any).code, 'ORDER_WAREHOUSE_NOT_PREPARED');
  const ready = run(base({ status: 'confirmed', supplyStatus: 'partial_ready' }), 'in_progress');
  assert.deepEqual(ready, { ok: true, unchanged: false });
  // Preparation alone must not allow the shipping state to be set through the order status path.
  assert.equal((run(base({ status: 'in_progress', shippingStatus: 'not_shipped' }), 'completed') as any).code, 'ORDER_DELIVERY_REQUIRED');
});

test('completion requires full delivery and financial clearance', () => {
  const delivered = base({ status: 'in_progress', shippingStatus: 'delivered', financialStatus: 'paid' });
  assert.deepEqual(run(delivered, 'completed'), { ok: true, unchanged: false });
  const unpaid = base({ status: 'in_progress', shippingStatus: 'delivered', financialStatus: 'unpaid' });
  assert.equal((run(unpaid, 'completed') as any).code, 'ORDER_FINANCIAL_CLEARANCE_REQUIRED');
});

test('cancellation is blocked by active shipments or shipped quantities', () => {
  assert.equal((run(base({ status: 'confirmed', financialStatus: 'unpaid' }), 'cancelled', { hasActiveShipments: true }) as any).code, 'ORDER_HAS_SHIPMENTS');
  const shipped = base({ status: 'confirmed', financialStatus: 'unpaid', items: [{ quantity: 2, shippedQuantity: 1 }] });
  assert.equal((run(shipped, 'cancelled') as any).code, 'ORDER_HAS_SHIPMENTS');
});

test('cancellation of a paid or credit-approved order requires the refund workflow', () => {
  assert.equal((run(base({ status: 'confirmed', financialStatus: 'paid' }), 'cancelled') as any).code, 'ORDER_REFUND_REQUIRED');
  assert.equal((run(base({ status: 'confirmed', financialStatus: 'credit_approved' }), 'cancelled') as any).code, 'ORDER_REFUND_REQUIRED');
});

test('an unpaid, unshipped order can be cancelled', () => {
  assert.deepEqual(run(base({ status: 'confirmed', financialStatus: 'unpaid' }), 'cancelled'), { ok: true, unchanged: false });
});

test('returns are only possible from completed orders', () => {
  assert.deepEqual(run(base({ status: 'completed' }), 'returned'), { ok: true, unchanged: false });
  assert.equal((run(base({ status: 'in_progress' }), 'returned') as any).code, 'ORDER_TRANSITION_INVALID');
});
