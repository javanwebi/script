export const customerOrderFilters = [
  ["all", "همه"],
  ["quote_pending", "در حال پردازش پیش‌فاکتور"],
  ["quote_ready", "در انتظار تأیید شما"],
  ["quote_approved", "در انتظار تکمیل خرید"],
  ["payment", "در انتظار پرداخت یا تأیید مالی"],
  ["processing", "در حال آماده‌سازی"],
  ["shipped", "در حال ارسال"],
  ["delivered", "تحویل‌شده"],
  ["closed", "لغوشده، ردشده یا منقضی"],
  ["quote_history", "سوابق پیش‌فاکتور"],
] as const;

export type CustomerOrderFilter = typeof customerOrderFilters[number][0];
type QuoteState = { status: string; priceValidityDate?: string | null };
type OrderState = { status: string; paymentStatus?: string | null };

export function parseCustomerOrderFilter(value: string | null): CustomerOrderFilter {
  return customerOrderFilters.find(([key]) => key === value)?.[0] ?? "all";
}

export function quoteDisplayStatus(quote: QuoteState, now = Date.now()): string {
  const expiry = quote.priceValidityDate ? Date.parse(quote.priceValidityDate) : NaN;
  if (["answered", "approved"].includes(quote.status) && Number.isFinite(expiry) && expiry <= now) return "expired";
  return quote.status;
}

export function matchesQuoteFilter(quote: QuoteState, filter: CustomerOrderFilter, now = Date.now()): boolean {
  const status = quoteDisplayStatus(quote, now);
  switch (filter) {
    case "all": return status !== "converted_to_order";
    case "quote_pending": return status === "pending";
    case "quote_ready": return status === "answered";
    case "quote_approved": return status === "approved";
    case "closed": return status === "rejected" || status === "expired";
    case "quote_history": return status === "converted_to_order";
    default: return false;
  }
}

export function matchesCustomerOrderFilter(order: OrderState, filter: CustomerOrderFilter): boolean {
  const settled = ["paid", "credit_approved", "check_approved"].includes(order.paymentStatus ?? "");
  switch (filter) {
    case "all": return true;
    case "closed": return order.status === "cancelled" || ["credit_rejected", "refunded"].includes(order.paymentStatus ?? "");
    case "shipped": return order.status === "shipped";
    case "delivered": return order.status === "delivered";
    case "payment": return ["registered", "processing"].includes(order.status) && !settled && !["credit_rejected", "refunded"].includes(order.paymentStatus ?? "");
    case "processing": return ["registered", "processing"].includes(order.status) && settled;
    default: return false;
  }
}
