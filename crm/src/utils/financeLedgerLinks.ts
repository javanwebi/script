export interface LedgerOrderLink {
  id: string;
  finalInvoiceId?: string;
  proformaId?: string;
  externalOrderId?: string;
}

export interface LedgerInvoiceLink {
  id: string;
  proformaId?: string;
  externalOrderId?: string;
}

export type LedgerCurrency = 'IRR' | 'TOMAN';

export function resolveInvoiceOrderLinks(
  orders: LedgerOrderLink[],
  invoices: LedgerInvoiceLink[],
): { invoicedOrderIds: Set<string>; ambiguousInvoiceIds: Set<string>; ambiguousOrderIds: Set<string> } {
  const invoicedOrderIds = new Set<string>();
  const ambiguousInvoiceIds = new Set<string>();
  const ambiguousOrderIds = new Set<string>();

  for (const invoice of invoices) {
    const exactMatches = orders.filter((order) =>
      order.finalInvoiceId === invoice.id ||
      Boolean(invoice.externalOrderId && order.externalOrderId === invoice.externalOrderId),
    );
    if (exactMatches.length === 1) {
      invoicedOrderIds.add(exactMatches[0].id);
      continue;
    }
    if (exactMatches.length > 1) {
      ambiguousInvoiceIds.add(invoice.id);
      exactMatches.forEach((order) => ambiguousOrderIds.add(order.id));
      continue;
    }

    if (!invoice.proformaId) continue;
    const proformaMatches = orders.filter((order) => order.proformaId === invoice.proformaId);
    if (proformaMatches.length === 1) invoicedOrderIds.add(proformaMatches[0].id);
    else if (proformaMatches.length > 1) {
      ambiguousInvoiceIds.add(invoice.id);
      proformaMatches.forEach((order) => ambiguousOrderIds.add(order.id));
    }
  }

  return { invoicedOrderIds, ambiguousInvoiceIds, ambiguousOrderIds };
}

export function isChequePaymentAlreadyCounted(
  cheque: { paymentId?: string },
  approvedPaymentIds: ReadonlySet<string>,
): boolean {
  return Boolean(cheque.paymentId && approvedPaymentIds.has(cheque.paymentId));
}

/** Resolve a return's currency only from its explicit currency or uniquely linked documents for the same customer. */
export function resolveReturnCurrency(
  returned: { currency?: string | null; contactId?: string; orderId?: string; proformaId?: string; invoiceId?: string },
  orders: Array<{ id: string; contactId?: string; currency?: string | null }>,
  proformas: Array<{ id: string; contactId?: string; currency?: string | null }>,
  invoices: Array<{ id: string; contactId?: string; currency?: string | null }>,
): LedgerCurrency | null {
  const supported = (currency?: string | null): currency is LedgerCurrency => currency === 'IRR' || currency === 'TOMAN';
  if (returned.currency !== undefined && returned.currency !== null && returned.currency !== '') {
    return supported(returned.currency) ? returned.currency : null;
  }
  if (!returned.contactId) return null;

  const linkedCurrencies: Array<string | null | undefined> = [];
  const refs = [
    { id: returned.orderId, rows: orders },
    { id: returned.proformaId, rows: proformas },
    { id: returned.invoiceId, rows: invoices },
  ];
  for (const ref of refs) {
    if (!ref.id) continue;
    const matches = ref.rows.filter((row) => row.id === ref.id && row.contactId === returned.contactId);
    if (matches.length !== 1) return null;
    linkedCurrencies.push(matches[0].currency);
  }
  if (!linkedCurrencies.length || linkedCurrencies.some((currency) => !supported(currency))) return null;
  const unique = new Set(linkedCurrencies);
  return unique.size === 1 ? linkedCurrencies[0] as LedgerCurrency : null;
}
