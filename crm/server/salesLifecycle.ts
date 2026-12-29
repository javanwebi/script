import { formatJalaliDate } from './db.ts';
import type { OrderRecord, PaymentRecord, ProformaRecord } from './db.ts';

// Exact server-side expiration takes precedence over the date-only legacy field.
export function isProformaExpired(pf: Pick<ProformaRecord, 'status' | 'priceValidityDate' | 'validUntilJalali'>, now = new Date()): boolean {
  if (pf.status === 'expired' || pf.status === 'rejected') return true;
  if (pf.priceValidityDate) {
    const deadline = Date.parse(pf.priceValidityDate);
    return !Number.isFinite(deadline) || deadline <= now.getTime();
  }
  const validUntil = String(pf.validUntilJalali || '').replace(/-/g, '/');
  return Boolean(validUntil && formatJalaliDate(now).replace(/-/g, '/') > validUntil);
}

export function exactPaymentAmount(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

// Compare in rials without rounding individual receipts (e.g. 9 IRR is not 1 TOMAN).
export function rialValue(amount: unknown, currency: unknown): number | null {
  const normalized = exactPaymentAmount(amount);
  if (normalized === null || (currency !== 'IRR' && currency !== 'TOMAN')) return null;
  const rial = normalized * (currency === 'TOMAN' ? 10 : 1);
  return Number.isSafeInteger(rial) ? rial : null;
}

export function verifiedPaymentTotal(payments: readonly PaymentRecord[], matches: (p: PaymentRecord) => boolean): number {
  return payments.filter(p => p.verificationStatus === 'approved' && matches(p))
    .reduce((sum, p) => sum + (rialValue(p.amount, p.currency) ?? 0), 0);
}

export function orderFinancialStatus(order: Pick<OrderRecord, 'payableAmount' | 'currency'>, verifiedRials: number): OrderRecord['financialStatus'] {
  const payableRials = rialValue(order.payableAmount, order.currency);
  return payableRials !== null && verifiedRials >= payableRials ? 'paid' : verifiedRials > 0 ? 'partially_paid' : 'unpaid';
}
