import type { ChequeInstallmentRecord, PaymentAllocationLeg, PaymentRecord } from './schemaV3.ts';

type Invoice = { id: string; contactId?: string; payableAmount: number; currency: 'IRR' | 'TOMAN' };
type Payment = Pick<PaymentRecord, 'id' | 'invoiceId' | 'contactId' | 'currency' | 'verificationStatus' | 'amount' | 'legs' | 'dataSource'>;
type Cheque = Pick<ChequeInstallmentRecord, 'id' | 'paymentId' | 'contactId' | 'currency' | 'kind' | 'chequeNumber' | 'amount' | 'status'>;

function positiveMoney(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

function chequeReference(leg: PaymentAllocationLeg) {
  return leg.chequeNo?.trim() || leg.referenceNo?.trim() || '';
}

/** Derives a separate view of linked evidence. Never uses the invoice's legacy paidAmount or customer's account balance. */
export function invoiceSettlement(invoice: Invoice, payments: readonly Payment[], cheques: readonly Cheque[]) {
  const relevant = payments.filter(p => p.invoiceId === invoice.id);
  let received = 0, pendingCheque = 0, approvedCredit = 0, incompleteEvidence = false;
  const sources = new Set<Payment['dataSource']>();
  const paymentCounts = new Map<string, number>();
  for (const p of relevant) paymentCounts.set(p.id, (paymentCounts.get(p.id) ?? 0) + 1);
  for (const payment of relevant) {
    if (payment.verificationStatus === 'rejected') continue;
    if (payment.verificationStatus !== 'approved' || !invoice.contactId || payment.contactId !== invoice.contactId ||
        payment.currency !== invoice.currency || paymentCounts.get(payment.id) !== 1 || !positiveMoney(payment.amount) ||
        !Array.isArray(payment.legs) || !payment.legs.length || new Set(payment.legs.map(l => l.id)).size !== payment.legs.length ||
        payment.legs.some(l => !positiveMoney(l.amount)) || payment.legs.reduce((s, l) => s + l.amount, 0) !== payment.amount) {
      incompleteEvidence = true;
      continue;
    }
    sources.add(payment.dataSource);
    for (const leg of payment.legs) {
      if (leg.status !== 'verified') { incompleteEvidence = true; continue; }
      if (leg.method === 'cash' || leg.method === 'bank_transfer') { received += leg.amount; continue; }
      if (leg.method === 'credit') { approvedCredit += leg.amount; continue; }
      if (leg.method !== 'check' && leg.method !== 'installment') { incompleteEvidence = true; continue; }
      const reference = chequeReference(leg);
      const kind = leg.method === 'check' ? 'cheque' : 'installment';
      const matches = reference ? cheques.filter(c => c.paymentId === payment.id && c.contactId === invoice.contactId &&
        c.currency === invoice.currency && c.kind === kind && c.chequeNumber?.trim() === reference && c.amount === leg.amount) : [];
      const matchingLegs = payment.legs.filter(l => l.method === leg.method && chequeReference(l) === reference && l.amount === leg.amount);
      if (matches.length !== 1 || matchingLegs.length !== 1) {
        pendingCheque += leg.amount;
        incompleteEvidence = true;
        continue;
      }
      switch (matches[0].status) {
        case 'cleared': received += leg.amount; break;
        case 'pending': case 'overdue': pendingCheque += leg.amount; break;
        case 'bounced': case 'cancelled': break;
        default: incompleteEvidence = true;
      }
    }
  }
  const reliableTotal = positiveMoney(invoice.payableAmount) && [received, pendingCheque, approvedCredit].every(Number.isSafeInteger);
  const outstanding = reliableTotal ? Math.max(invoice.payableAmount - received, 0) : null;
  const status = !reliableTotal || received > invoice.payableAmount || !sources.size
    ? 'unverified'
    : received === invoice.payableAmount && !incompleteEvidence && !pendingCheque && !approvedCredit
      ? 'settled'
      : received === invoice.payableAmount ? 'unverified'
      : received > 0 ? 'partially_received'
      : pendingCheque > 0 ? 'awaiting_cheque_clearance'
      : approvedCredit > 0 ? 'credit_outstanding' : 'unverified';
  return { invoiceId: invoice.id, currency: invoice.currency, status, received: reliableTotal ? received : null,
    outstanding: sources.size ? outstanding : null, pendingCheque: reliableTotal ? pendingCheque : null,
    approvedCredit: reliableTotal ? approvedCredit : null, sources: [...sources].sort(),
    requiresReview: incompleteEvidence || status === 'unverified' };
}

