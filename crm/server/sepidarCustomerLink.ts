import type { ContactRecord, PaymentMethodType } from './db.ts';
import type { SepidarCustomer } from './sepidarReadOnly.ts';

export function applySepidarCustomerLedger(
  current: ContactRecord, customer: SepidarCustomer, syncedAt: string,
): void {
  // Accounting is read-only and never owns the CRM's website price grade.
  const sourcePayment = customer.paymentProfile || {};
  const allowedMethods: PaymentMethodType[] = Array.isArray(sourcePayment.allowedMethods)
    ? sourcePayment.allowedMethods.filter((method): method is PaymentMethodType => ['cash', 'credit', 'check'].includes(String(method)))
    : [];
  const defaultMethod = allowedMethods.includes(sourcePayment.defaultMethod as PaymentMethodType)
    ? sourcePayment.defaultMethod as PaymentMethodType
    : null;
  const numeric = (value: unknown) => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
  current.accountingCode = customer.customerCode;
  current.commercialDataStatus = 'linked';
  current.commercialDataSyncedAt = syncedAt;
  current.currentDebt = customer.currentDebt !== undefined ? numeric(customer.currentDebt) : undefined;
  current.paymentProfile = {
    allowedMethods,
    defaultMethod,
    cashDiscountPercent: numeric(sourcePayment.cashDiscountPercent),
    creditLimit: numeric(sourcePayment.creditLimit),
    creditUsed: numeric(sourcePayment.creditUsed),
    creditTermDays: numeric(sourcePayment.creditTermDays),
    checkLimit: numeric(sourcePayment.checkLimit),
    checkMaxDays: numeric(sourcePayment.checkMaxDays),
    activeChecksCount: numeric(sourcePayment.activeChecksCount),
    activeChecksAmount: numeric(sourcePayment.activeChecksAmount),
    notes: current.paymentProfile?.notes || '',
  };
  current.updatedAt = syncedAt;
}
