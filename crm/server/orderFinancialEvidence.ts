// Derives settlement evidence for one order from the exact payment, cleared-cheque and
// credit-reservation records linked to that order. Unverified receipts and uncleared cheques
// never authorize fulfillment; check legs are counted only once, when their cheque clears.
import { rialValue, sumRialValues } from './salesLifecycle.ts';
import type { ChequeInstallmentRecord, CreditReservationRecord, OrderRecord, PaymentRecord } from './db.ts';
import type { FinancialEvidence, FinancialStatus } from './orderWorkflow.ts';

const CASH_METHODS = new Set(['cash', 'bank_transfer']);
const NON_CASH_METHODS = new Set(['check', 'installment', 'credit', 'agreed']);

export function verifiedCashPaymentAmount(payment: Pick<PaymentRecord, 'verificationStatus' | 'method' | 'amount' | 'legs'>): number {
  if (payment.verificationStatus !== 'approved') return 0;
  if (Array.isArray(payment.legs) && payment.legs.length) {
    return payment.legs.filter(leg => leg.status === 'verified' && CASH_METHODS.has(leg.method))
      .reduce((sum, leg) => sum + (Number.isSafeInteger(leg.amount) && leg.amount > 0 ? leg.amount : 0), 0);
  }
  return CASH_METHODS.has(payment.method) && Number.isSafeInteger(payment.amount) && payment.amount > 0
    ? payment.amount : 0;
}

function verifiedCashPaymentRials(payment: PaymentRecord): number | null {
  if (payment.verificationStatus !== 'approved') return null;
  if (Array.isArray(payment.legs) && payment.legs.length) {
    return sumRialValues(payment.legs
      .filter(leg => leg.status === 'verified' && CASH_METHODS.has(leg.method))
      .map(leg => rialValue(leg.amount, payment.currency)));
  }
  return NON_CASH_METHODS.has(payment.method) ? null : rialValue(payment.amount, payment.currency);
}

function clearedChequeMatchesPayment(
  cheque: ChequeInstallmentRecord,
  payment: PaymentRecord,
): boolean {
  if (payment.contactId !== cheque.contactId ||
      payment.currency !== cheque.currency || (payment.orderId || undefined) !== (cheque.orderId || undefined) ||
      !Number.isSafeInteger(cheque.amount) || cheque.amount <= 0) return false;
  const method = cheque.kind === 'cheque' ? 'check' : 'installment';
  if (!Array.isArray(payment.legs) || !payment.legs.length) {
    return payment.method === method && payment.amount === cheque.amount &&
      (!cheque.chequeNumber || cheque.chequeNumber === payment.referenceNumber);
  }
  return payment.legs.some(leg => leg.method === method && leg.amount === cheque.amount &&
    (!cheque.chequeNumber || cheque.chequeNumber === leg.chequeNo || cheque.chequeNumber === leg.referenceNo));
}

/** Verified cash/transfer legs plus cleared cheque/installment legs, with exact parent linkage. */
export function verifiedSettlementTotal(
  payments: readonly PaymentRecord[],
  cheques: readonly ChequeInstallmentRecord[],
  matches: (payment: PaymentRecord) => boolean,
): number {
  const relevant = payments.filter(matches);
  const paymentById = new Map<string,PaymentRecord>();
  for(const payment of relevant)paymentById.set(payment.id,payment);
  const cash = relevant.map(verifiedCashPaymentRials);
  const cleared:(number|null)[]=[];
  for(const cheque of cheques){
    if(cheque.status!=='cleared'||!cheque.paymentId)continue;
    const parent=paymentById.get(cheque.paymentId);
    if(parent&&clearedChequeMatchesPayment(cheque,parent))cleared.push(rialValue(cheque.amount,cheque.currency));
  }
  return sumRialValues([...cash, ...cleared]);
}

export function hasUnsettledOrderFinance(
  order: Pick<OrderRecord,'id'|'contactId'>,
  payments: readonly PaymentRecord[],
  cheques: readonly ChequeInstallmentRecord[],
): boolean {
  if(payments.some(payment=>payment.orderId===order.id&&payment.contactId===order.contactId&&payment.verificationStatus==='pending'))return true;
  return cheques.some(cheque=>cheque.orderId===order.id&&cheque.contactId===order.contactId&&
    (cheque.status==='pending'||cheque.status==='overdue'));
}

export function financialStatusFromEvidence(evidence: FinancialEvidence): FinancialStatus {
  if (!Number.isSafeInteger(evidence.payableRials) || evidence.payableRials <= 0) return 'unpaid';
  if (evidence.verifiedPaidRials >= evidence.payableRials) return 'paid';
  if (evidence.reservedCreditRials > 0 &&
      evidence.verifiedPaidRials + evidence.reservedCreditRials >= evidence.payableRials) return 'credit_approved';
  if (evidence.verifiedPaidRials > 0) return 'partially_paid';
  return 'unpaid';
}

export function orderFinancialEvidence(
  order: Pick<OrderRecord, 'id' | 'contactId' | 'payableAmount' | 'currency'>,
  payments: readonly PaymentRecord[],
  reservations: readonly Pick<CreditReservationRecord, 'orderId' | 'status' | 'amount' | 'currency'>[],
  cheques: readonly ChequeInstallmentRecord[] = [],
): FinancialEvidence {
  const verifiedPaidRials = verifiedSettlementTotal(payments, cheques, payment =>
    payment.orderId === order.id && payment.contactId === order.contactId);
  const standaloneCleared = cheques.filter(cheque => cheque.status === 'cleared' && !cheque.paymentId &&
    cheque.orderId === order.id && cheque.contactId === order.contactId)
    .map(cheque => rialValue(cheque.amount, cheque.currency));
  const reservedCreditRials = sumRialValues(reservations
    .filter(reservation => reservation.orderId === order.id && reservation.status === 'reserved')
    .map(reservation => rialValue(reservation.amount, reservation.currency)));
  const payableRials = rialValue(order.payableAmount, order.currency) ?? 0;
  return { verifiedPaidRials: sumRialValues([verifiedPaidRials, ...standaloneCleared]), reservedCreditRials, payableRials };
}
