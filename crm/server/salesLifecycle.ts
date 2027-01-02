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

// Sums integer rial values without JS floating-point overflow. All supported order totals
// are themselves safe integers, so saturating above MAX_SAFE_INTEGER preserves every
// settlement decision while never manufacturing a rounded amount.
export function sumRialValues(values: readonly (number | null)[]): number {
  const cap=BigInt(Number.MAX_SAFE_INTEGER);
  let total=0n;
  for(const value of values)if(value!==null&&Number.isSafeInteger(value)&&value>0)total+=BigInt(value);
  return Number(total>cap?cap:total);
}

export function verifiedPaymentTotal(payments: readonly PaymentRecord[], matches: (p: PaymentRecord) => boolean): number {
  return sumRialValues(payments.filter(p => p.verificationStatus === 'approved' && matches(p))
    .map(p => rialValue(p.amount, p.currency)));
}

export function orderFinancialStatus(order: Pick<OrderRecord, 'payableAmount' | 'currency'>, verifiedRials: number): OrderRecord['financialStatus'] {
  const payableRials = rialValue(order.payableAmount, order.currency);
  return payableRials !== null && verifiedRials >= payableRials ? 'paid' : verifiedRials > 0 ? 'partially_paid' : 'unpaid';
}
