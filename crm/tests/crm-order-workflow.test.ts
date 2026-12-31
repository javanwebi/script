import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertOrderStatusTransition, assertFinancialTransition, assertSupplyTransition, assertShippingTransition,
  assertExitAuthorized, availableCredit, hasFinancialClearance, OrderWorkflowError,
  ORDER_STATUS_TRANSITIONS, FINANCIAL_TRANSITIONS, SUPPLY_TRANSITIONS, SHIPPING_TRANSITIONS,
  type OrderWorkflowOrder,
} from '../server/orderWorkflow.ts';

const order = (over: Partial<OrderWorkflowOrder> = {}): OrderWorkflowOrder => ({
  status: 'draft', financialStatus: 'unpaid', supplyStatus: 'pending_check', shippingStatus: 'not_shipped',
  items: [{ quantity: 2, shippedQuantity: 0 }], ...over,
});
const approvedProforma = { status: 'customer_approved' };
const draftProforma = { status: 'proforma_sent' };
const ctx = (o: OrderWorkflowOrder, extra: { proforma?: { status: string } | null; hasActiveShipments?: boolean } = {}) => ({
  order: o, proforma: extra.proforma === undefined ? approvedProforma : extra.proforma, hasActiveShipments: extra.hasActiveShipments ?? false,
});
const codeOf = (fn: () => unknown) => {
  try { fn(); return null; } catch (e) {
    assert.ok(e instanceof OrderWorkflowError, `unexpected error: ${String(e)}`);
    return (e as OrderWorkflowError).code;
  }
};

// ---- Commercial status -------------------------------------------------------------------

test('unknown order status is rejected with 422', () => {
  const e = (() => { try { assertOrderStatusTransition(ctx(order()), 'shipped_out'); } catch (x) { return x as OrderWorkflowError; } })();
  assert.equal(e?.httpStatus, 422);
  assert.equal(e?.code, 'ORDER_STATUS_INVALID');
});

test('same-status update is accepted as unchanged', () => {
  assert.deepEqual(assertOrderStatusTransition(ctx(order({ status: 'confirmed' })), 'confirmed'), { unchanged: true });
});

test('draft cannot jump to in_progress or completed', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'draft' })), 'in_progress')), 'ORDER_TRANSITION_INVALID');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'draft' })), 'completed')), 'ORDER_TRANSITION_INVALID');
});

test('confirmation requires customer-approved proforma, not financial clearance', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'draft' }), { proforma: draftProforma }), 'confirmed')), 'ORDER_CUSTOMER_CONFIRMATION_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'draft', financialStatus: 'unpaid' })), 'confirmed')), null);
});

test('preparation: confirmed + firm warehouse reservation, without financial clearance or final invoice', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', supplyStatus: 'checking' })), 'in_progress')), 'ORDER_WAREHOUSE_NOT_RESERVED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', supplyStatus: 'partial_ready', financialStatus: 'unpaid' })), 'in_progress')), null);
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'draft', supplyStatus: 'ready' })), 'in_progress')), 'ORDER_TRANSITION_INVALID');
});

test('completion requires delivery and financial clearance', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress', shippingStatus: 'shipped', financialStatus: 'paid' })), 'completed')), 'ORDER_DELIVERY_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress', shippingStatus: 'delivered', financialStatus: 'unpaid' })), 'completed')), 'ORDER_FINANCIAL_CLEARANCE_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress', shippingStatus: 'delivered', financialStatus: 'credit_approved' })), 'completed')), null);
});

test('cancellation blocked by shipments, shipped quantities and paid/credit positions', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed' }), { hasActiveShipments: true }), 'cancelled')), 'ORDER_HAS_SHIPMENTS');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', items: [{ quantity: 2, shippedQuantity: 1 }] })), 'cancelled')), 'ORDER_HAS_SHIPMENTS');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'partially_paid' })), 'cancelled')), 'ORDER_REFUND_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'credit_approved' })), 'cancelled')), 'ORDER_REFUND_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'unpaid' })), 'cancelled')), null);
});

test('returns only from completed orders', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'completed' })), 'returned')), null);
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress' })), 'returned')), 'ORDER_TRANSITION_INVALID');
});

// ---- Financial axis -------------------------------------------------------------------------

test('a credit-permitted customer is NOT financially cleared by policy alone', () => {
  assert.equal(hasFinancialClearance(order({ financialStatus: 'partially_paid' })), false);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'pending_verification' })), false);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'credit_approved' })), true);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'paid' })), true);
});

test('financial transitions follow the table; paid is terminal', () => {
  assert.equal(codeOf(() => assertFinancialTransition('unpaid', 'paid')), null);
  assert.equal(codeOf(() => assertFinancialTransition('paid', 'unpaid')), 'FINANCIAL_TRANSITION_INVALID');
  assert.equal(codeOf(() => assertFinancialTransition('unpaid', 'bogus')), 'FINANCIAL_STATUS_INVALID');
});

test('available credit subtracts usage, debt and active reservations', () => {
  assert.equal(availableCredit({ creditLimit: 1000, creditUsed: 200, currentDebt: 300, activeReservationTotal: 100 }), 600);
  assert.equal(availableCredit({ creditLimit: 1000, creditUsed: 0, currentDebt: 0, activeReservationTotal: 1200 }), 0);
  assert.equal(availableCredit({ creditLimit: 0, creditUsed: 0, currentDebt: 0, activeReservationTotal: 0 }), 0);
});

// ---- Supply and shipping axes -----------------------------------------------------------------

test('supply transitions reject unknown values and undefined edges', () => {
  assert.equal(codeOf(() => assertSupplyTransition('pending_check', 'ready')), null);
  assert.equal(codeOf(() => assertSupplyTransition('pending_check', 'nope')), 'SUPPLY_STATUS_INVALID');
});

test('shipping: delivered is terminal; not_shipped cannot skip to delivered', () => {
  assert.equal(codeOf(() => assertShippingTransition('delivered', 'shipped')), 'SHIPPING_TRANSITION_INVALID');
  assert.equal(codeOf(() => assertShippingTransition('not_shipped', 'delivered')), 'SHIPPING_TRANSITION_INVALID');
  assert.equal(codeOf(() => assertShippingTransition('ready_to_ship', 'delivered')), null);
});

// ---- Exit authorization --------------------------------------------------------------------------

test('exit requires financial clearance even when warehouse is fully prepared', () => {
  const prepared = order({ status: 'in_progress', supplyStatus: 'ready', financialStatus: 'partially_paid' });
  assert.equal(codeOf(() => assertExitAuthorized(ctx(prepared))), 'FULFILLMENT_FINANCE_REQUIRED');
});

test('exit requires an active order and a firm reservation', () => {
  assert.equal(codeOf(() => assertExitAuthorized(ctx(order({ status: 'draft', financialStatus: 'paid', supplyStatus: 'ready' })))), 'EXIT_ORDER_INACTIVE');
  assert.equal(codeOf(() => assertExitAuthorized(ctx(order({ status: 'confirmed', financialStatus: 'paid', supplyStatus: 'checking' })))), 'EXIT_WAREHOUSE_NOT_RESERVED');
  assert.equal(codeOf(() => assertExitAuthorized(ctx(order({ status: 'confirmed', financialStatus: 'paid', supplyStatus: 'partial_ready' })))), null);
});

// ---- Transition table integrity ---------------------------------------------------------------------

test('every transition target is a declared state on its axis', () => {
  const check = (table: Record<string, readonly string[]>) => {
    for (const targets of Object.values(table)) for (const t of targets) assert.ok(t in table, `undeclared state ${t}`);
  };
  check(ORDER_STATUS_TRANSITIONS); check(FINANCIAL_TRANSITIONS); check(SUPPLY_TRANSITIONS); check(SHIPPING_TRANSITIONS);
});
