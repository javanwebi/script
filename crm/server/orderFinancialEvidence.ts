// Derives financial evidence for one order from the same records the payment and credit
// workflows write. Verified totals use salesLifecycle.verifiedPaymentTotal, which is the
// rule that also sets the order's stored financialStatus, so the two cannot disagree.
import { rialValue, verifiedPaymentTotal } from './salesLifecycle.ts';
import type { FinancialEvidence } from './orderWorkflow.ts';
import type { CreditReservationRecord, OrderRecord, PaymentRecord } from './db.ts';

export function orderFinancialEvidence(
  order: Pick<OrderRecord, 'id' | 'contactId' | 'payableAmount' | 'currency'>,
  payments: readonly PaymentRecord[],
  reservations: readonly Pick<CreditReservationRecord, 'orderId' | 'status' | 'amount' | 'currency'>[],
): FinancialEvidence {
  const verifiedPaidRials = verifiedPaymentTotal(payments, (p) => p.orderId === order.id && p.contactId === order.contactId);
  const reservedCreditRials = reservations
    .filter((r) => r.orderId === order.id && r.status === 'reserved')
    .reduce((sum, r) => sum + (rialValue(r.amount, r.currency) ?? 0), 0);
  const payableRials = rialValue(order.payableAmount, order.currency) ?? 0;
  return { verifiedPaidRials, reservedCreditRials, payableRials };
}
