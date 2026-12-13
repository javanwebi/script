import type { InquiryItem } from "../../context/CartContext";
import { parseQuotePaymentPolicy } from "../../../crm/server/quotePaymentPolicy";
import { resolveCustomerProforma } from "../../utils/customerProformaPresentation";
import { customerOrderFilters, matchesCustomerOrderFilter, matchesQuoteFilter, parseCustomerOrderFilter, type CustomerOrderFilter } from "../../utils/customerOrderFilters";

export function parseMyOrderFilter(value: string | null): CustomerOrderFilter {
  const filter = parseCustomerOrderFilter(value);
  return filter === "quote_approved" ? "payment" : filter;
}

type QuoteState = Pick<InquiryItem, "id" | "customerId" | "status" | "sepidarDocument" | "crmPaymentPolicy">;
type OrderState = { status: string; paymentStatus?: string | null };

export function matchesVisibleCustomerQuote(quote: QuoteState, customerId: string | undefined, filter: CustomerOrderFilter, now = Date.now()) {
  if (!customerId || quote.customerId !== customerId) return false;
  const presentation = resolveCustomerProforma(quote, customerId, now);
  const canCompletePurchase = presentation.status === "approved" && presentation.actionable
    && Boolean(parseQuotePaymentPolicy(quote.crmPaymentPolicy));
  if (filter === "payment" || filter === "quote_approved") return canCompletePurchase;
  const status = presentation.status === "reviewing" || presentation.status === "awaiting_validity" ||
    (!presentation.document && ["answered", "approved"].includes(presentation.status)) ||
    (presentation.status === "approved" && !canCompletePurchase)
    ? "pending" : presentation.status;
  return matchesQuoteFilter({ status }, filter, now);
}

export function countCustomerOrders(orders: readonly OrderState[], quotes: readonly QuoteState[], customerId?: string) {
  const now = Date.now();
  return Object.fromEntries(customerOrderFilters.map(([key]) => [
    key, orders.filter(order => matchesCustomerOrderFilter(order, key)).length +
      quotes.filter(quote => matchesVisibleCustomerQuote(quote, customerId, key, now)).length,
  ])) as Record<CustomerOrderFilter, number>;
}
