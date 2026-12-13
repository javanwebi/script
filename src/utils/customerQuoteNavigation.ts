/** Route by the signed-in customer, not by the public product URL. */
export function customerQuoteOrdersPath(customer: { approvedB2B?: boolean } | null | undefined): string {
  return customer?.approvedB2B === true
    ? '/account?tab=orders_pricelist&filter=quote_pending'
    : '/consumer-dashboard?tab=orders&filter=quote_pending';
}

export const MAX_QUOTE_QUANTITY = 9999;
export function isValidQuoteQuantity(quantity: number): boolean {
  return Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_QUOTE_QUANTITY;
}
