import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderFinancialEvidence } from '../server/orderFinancialEvidence.ts';
import {
  assertOrderStatusTransition, assertFinancialTransition, assertSupplyTransition, assertShippingTransition,
  assertExitAuthorized, assertShipmentExitCheckPassed, assertFinancialClearance, availableCredit,
  hasFinancialClearance, OrderWorkflowError,
  ORDER_STATUS_TRANSITIONS, FINANCIAL_TRANSITIONS, SUPPLY_TRANSITIONS, SHIPPING_TRANSITIONS,
  type OrderWorkflowOrder, type FinancialEvidence,
} from '../server/orderWorkflow.ts';

const order = (over: Partial<OrderWorkflowOrder> = {}): OrderWorkflowOrder => ({
  status: 'draft', financialStatus: 'paid', supplyStatus: 'ready', shippingStatus: 'not_shipped',
  items: [{ quantity: 2, shippedQuantity: 0 }], ...over,
});
const fullyPaid: FinancialEvidence = { verifiedPaidRials: 1000, reservedCreditRials: 0, payableRials: 1000 };
const none: FinancialEvidence = { verifiedPaidRials: 0, reservedCreditRials: 0, payableRials: 1000 };
const approvedProforma = { status: 'customer_approved' };
const draftProforma = { status: 'proforma_sent' };
const ctx = (o: OrderWorkflowOrder, extra: { proforma?: { status: string } | null; hasActiveShipments?: boolean; evidence?: FinancialEvidence | null } = {}) => ({
  order: o,
  proforma: extra.proforma === undefined ? approvedProforma : extra.proforma,
  hasActiveShipments: extra.hasActiveShipments ?? false,
  evidence: extra.evidence === undefined ? fullyPaid : extra.evidence,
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
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'draft', financialStatus: 'unpaid' }), { evidence: none }), 'confirmed')), null);
});

test('preparation: confirmed + firm warehouse reservation, without financial clearance or final invoice', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', supplyStatus: 'checking' })), 'in_progress')), 'ORDER_WAREHOUSE_NOT_RESERVED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', supplyStatus: 'partial_ready', financialStatus: 'unpaid' }), { evidence: none }), 'in_progress')), null);
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'draft', supplyStatus: 'ready' })), 'in_progress')), 'ORDER_TRANSITION_INVALID');
});

test('completion requires delivery and real financial evidence', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress', shippingStatus: 'shipped' })), 'completed')), 'ORDER_DELIVERY_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress', shippingStatus: 'delivered' }), { evidence: none }), 'completed')), 'ORDER_FINANCIAL_CLEARANCE_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress', shippingStatus: 'delivered', financialStatus: 'credit_approved' }), { evidence: { verifiedPaidRials: 0, reservedCreditRials: 1000, payableRials: 1000 } }), 'completed')), null);
});

test('cancellation blocked by shipments, shipped quantities and paid/credit positions', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'unpaid' }, ), { hasActiveShipments: true }), 'cancelled')), 'ORDER_HAS_SHIPMENTS');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'unpaid', items: [{ quantity: 2, shippedQuantity: 1 }] })), 'cancelled')), 'ORDER_HAS_SHIPMENTS');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'partially_paid' })), 'cancelled')), 'ORDER_REFUND_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'credit_approved' })), 'cancelled')), 'ORDER_REFUND_REQUIRED');
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'confirmed', financialStatus: 'unpaid' }), { evidence: none }), 'cancelled')), null);
});

test('returns only from completed orders', () => {
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'completed' })), 'returned')), null);
  assert.equal(codeOf(() => assertOrderStatusTransition(ctx(order({ status: 'in_progress' })), 'returned')), 'ORDER_TRANSITION_INVALID');
});

// ---- Financial evidence --------------------------------------------------------------------

test('status "paid" without verified payment records is NOT clearance', () => {
  assert.equal(hasFinancialClearance(order({ financialStatus: 'paid' }), none), false);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'paid' }), { verifiedPaidRials: 999, reservedCreditRials: 0, payableRials: 1000 }), false);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'paid' }), fullyPaid), true);
});

test('status "credit_approved" needs a reservation linked to this order', () => {
  assert.equal(hasFinancialClearance(order({ financialStatus: 'credit_approved' }), none), false);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'credit_approved' }), { verifiedPaidRials: 0, reservedCreditRials: 400, payableRials: 1000 }), false);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'credit_approved' }), { verifiedPaidRials: 0, reservedCreditRials: 1000, payableRials: 1000 }), true);
});

test('partially paid or pending verification never clears, even with a credit-permitted policy', () => {
  assert.equal(hasFinancialClearance(order({ financialStatus: 'partially_paid' }), fullyPaid), false);
  assert.equal(hasFinancialClearance(order({ financialStatus: 'pending_verification' }), fullyPaid), false);
});

test('orderFinancialEvidence counts only approved payments and active reservations of this order and contact', () => {
  const o = { id: 'ord-1', contactId: 'c-1', payableAmount: 100, currency: 'TOMAN' as const };
  const payments = [
    { orderId: 'ord-1', contactId: 'c-1', amount: 60, currency: 'TOMAN', verificationStatus: 'approved' },
    { orderId: 'ord-1', contactId: 'c-1', amount: 30, currency: 'TOMAN', verificationStatus: 'pending' },
    { orderId: 'ord-2', contactId: 'c-1', amount: 500, currency: 'TOMAN', verificationStatus: 'approved' },
    { orderId: 'ord-1', contactId: 'c-9', amount: 500, currency: 'TOMAN', verificationStatus: 'approved' },
  ] as any[];
  const reservations = [
    { orderId: 'ord-1', status: 'reserved', amount: 20, currency: 'TOMAN' },
    { orderId: 'ord-1', status: 'released', amount: 500, currency: 'TOMAN' },
    { orderId: 'ord-2', status: 'reserved', amount: 900, currency: 'TOMAN' },
  ] as any[];
  const evidence = orderFinancialEvidence(o as any, payments, reservations);
  // TOMAN is converted to rials: 60 TOMAN = 600 rial, 20 TOMAN = 200 rial, 100 TOMAN payable = 1000 rial.
  assert.deepEqual(evidence, { verifiedPaidRials: 600, reservedCreditRials: 200, payableRials: 1000 });
  assert.equal(hasFinancialClearance({ financialStatus: 'paid' }, evidence), false);
  // 600 paid + 200 reserved = 800 < 1000 payable: credit status alone is not enough.
  assert.equal(hasFinancialClearance({ financialStatus: 'credit_approved' }, evidence), false);
  assert.equal(hasFinancialClearance({ financialStatus: 'credit_approved' }, { ...evidence, reservedCreditRials: 400 }), true);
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

test('exit requires real financial evidence even when warehouse is fully prepared', () => {
  const prepared = order({ status: 'in_progress', supplyStatus: 'ready', financialStatus: 'partially_paid' });
  assert.equal(codeOf(() => assertExitAuthorized(ctx(prepared, { evidence: fullyPaid }))), 'FULFILLMENT_FINANCE_REQUIRED');
});

test('exit requires an active order and a firm reservation', () => {
  assert.equal(codeOf(() => assertExitAuthorized(ctx(order({ status: 'draft' })))), 'EXIT_ORDER_INACTIVE');
  assert.equal(codeOf(() => assertExitAuthorized(ctx(order({ status: 'confirmed', supplyStatus: 'checking' })))), 'EXIT_WAREHOUSE_NOT_RESERVED');
  assert.equal(codeOf(() => assertExitAuthorized(ctx(order({ status: 'confirmed', supplyStatus: 'partial_ready' })))), null);
});

test('a shipment needs its latest final control to be passed', () => {
  const t = (m: number) => new Date(Date.UTC(2026, 11, 31, 10, m)).toISOString();
  assert.equal(codeOf(() => assertShipmentExitCheckPassed('shp-1', [])), 'EXIT_CHECK_REQUIRED');
  assert.equal(codeOf(() => assertShipmentExitCheckPassed('shp-1', [{ shipment_id: 'shp-1', status: 'passed', checked_at: t(1) }])), null);
  // A later failed control blocks the shipment even after an earlier pass.
  assert.equal(codeOf(() => assertShipmentExitCheckPassed('shp-1', [
    { shipment_id: 'shp-1', status: 'passed', checked_at: t(1) },
    { shipment_id: 'shp-1', status: 'failed', checked_at: t(5) },
  ])), 'EXIT_CHECK_REQUIRED');
  // Checks of another shipment do not count.
  assert.equal(codeOf(() => assertShipmentExitCheckPassed('shp-1', [{ shipment_id: 'shp-2', status: 'passed', checked_at: t(1) }])), 'EXIT_CHECK_REQUIRED');
});

// ---- Transition table integrity ---------------------------------------------------------------------

test('every transition target is a declared state on its axis', () => {
  const check = (table: Record<string, readonly string[]>) => {
    for (const targets of Object.values(table)) for (const t of targets) assert.ok(t in table, `undeclared state ${t}`);
  };
  check(ORDER_STATUS_TRANSITIONS); check(FINANCIAL_TRANSITIONS); check(SUPPLY_TRANSITIONS); check(SHIPPING_TRANSITIONS);
});
