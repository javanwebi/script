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
type QuoteState = { status: string; customerDecision?: string | null; items?: readonly unknown[] | null; priceValidityDate?: string | null };
type OrderState = { status: string; paymentStatus?: string | null };

export function customerPaymentLabel(status?: string | null): string {
  switch (status) {
    case 'paid': return 'پرداخت تأییدشده';
    case 'credit_approved': return 'اعتبار تأییدشده';
    case 'check_approved': return 'چک تأییدشده';
    case 'credit_rejected': return 'اعتبار ردشده';
    case 'refunded': return 'وجه بازگشت داده شد';
    case 'awaiting_payment': return 'در انتظار پرداخت';
    case 'pending_review': return 'در انتظار تأیید مالی';
    default: return 'وضعیت مالی نامشخص';
  }
}

export function receiptMatchesPaymentFilter(order: OrderState, filter: 'all' | 'paid' | 'pending'): boolean {
  if (filter === 'all') return true;
  if (filter === 'paid') return order.paymentStatus === 'paid';
  return order.status !== 'cancelled' && ['awaiting_payment', 'pending_review'].includes(order.paymentStatus ?? '');
}

export function parseCustomerOrderFilter(value: string | null): CustomerOrderFilter {
  return customerOrderFilters.find(([key]) => key === value)?.[0] ?? "all";
}

export function quoteDisplayStatus(quote: QuoteState, now = Date.now()): string {
  const expiry = quote.priceValidityDate ? Date.parse(quote.priceValidityDate) : NaN;
  if (["answered", "approved"].includes(quote.status) && Number.isFinite(expiry) && expiry <= now) return "expired";
  if (quote.status === "approved" && (!Number.isFinite(expiry) ||
      ("customerDecision" in quote && quote.customerDecision !== "accepted") ||
      ("items" in quote && !quote.items?.length))) return "needs_review";
  return quote.status;
}

export function matchesQuoteFilter(quote: QuoteState, filter: CustomerOrderFilter, now = Date.now()): boolean {
  const status = quoteDisplayStatus(quote, now);
  switch (filter) {
    case "all": return status !== "converted_to_order";
    case "quote_pending": return status === "pending" || status === "needs_review";
    case "quote_ready": return status === "answered";
    case "quote_approved": return status === "approved";
    case "closed": return status === "rejected" || status === "expired";
    case "quote_history": return status === "converted_to_order";
    default: return false;
  }
}

export function matchesCustomerOrderFilter(order: OrderState, filter: CustomerOrderFilter): boolean {
  const settled = ["paid", "credit_approved", "check_approved"].includes(order.paymentStatus ?? "");
  const closed = order.status === "cancelled" || ["credit_rejected", "refunded"].includes(order.paymentStatus ?? "");
  switch (filter) {
    case "all": return true;
    case "closed": return closed;
    case "shipped": return !closed && order.status === "shipped";
    case "delivered": return !closed && order.status === "delivered";
    case "payment": return !closed && ["registered", "processing"].includes(order.status) && !settled;
    case "processing": return !closed && ["registered", "processing"].includes(order.status) && settled;
    default: return false;
  }
}

export function purchaseMatches(query: string, fields: readonly unknown[]) {
  const clean = (value: unknown) => String(value ?? "").normalize("NFKC").toLowerCase()
    .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632))
    .replace(/ك/g, "ک").replace(/[يى]/g, "ی").replace(/[\s\u200c-]+/g, "");
  const needle = clean(query);
  return !needle || fields.some(field => clean(field).includes(needle));
}

type SearchableQuote = Omit<QuoteState, "items"> & {
  id: string; requestNumber?: string | null; convertedOrderId?: string | null;
  product?: { name?: string; code?: string };
  items?: readonly { productCode?: string; productName?: string }[] | null;
};
export function quoteMatches(query: string, item: SearchableQuote) {
  return !query.trim() || purchaseMatches(query, [item.id, item.requestNumber, item.convertedOrderId,
    item.product?.code, item.product?.name]) ||
    Boolean(item.items?.some(line => purchaseMatches(query, [line.productCode, line.productName])));
}

export function orderGuide(order: OrderState & {trackingCode?: string | null}) {
  const guide = (step: number, title: string, next: string) => ({step, title, next});
  if (order.paymentStatus === 'refunded') return guide(-1,'مبلغ بازگشت داده شده','برای پیگیری بازگشت وجه، شماره سفارش را به واحد مالی بدهید.');
  if (order.status === 'cancelled') return guide(-1,'سفارش لغو شده','برای خرید دوباره، قیمت و موجودی را مجدداً استعلام کنید.');
  if (order.paymentStatus === 'credit_rejected') return guide(-1,'اعتبار تأیید نشد','برای تغییر روش پرداخت با فروش هماهنگ کنید.');
  if (order.status === 'delivered') return guide(3,'تحویل شده','اگر اقلام مغایرت دارند، شماره سفارش و کد کالا را به پشتیبانی بدهید.');
  if (order.status === 'shipped') return guide(2,'در مسیر تحویل',order.trackingCode?.trim() ? 'کد رهگیری را برای پیگیری مرسوله نزد شرکت حمل استفاده کنید.' : 'واحد ارسال هنوز کد رهگیری ثبت نکرده است.');
  if (matchesCustomerOrderFilter(order,'processing')) return guide(1,'آماده‌سازی در انبار','واحد انبار سفارش را برای ارسال آماده می‌کند.');
  if (order.paymentStatus === 'awaiting_payment') return guide(0,'در انتظار پرداخت','اگر پرداخت کرده‌اید، پیش از پرداخت مجدد با مالی هماهنگ کنید.');
  if (order.paymentStatus === 'pending_review') return guide(0,'بررسی مالی','نتیجه بررسی واحد مالی در همین صفحه نمایش داده می‌شود.');
  return guide(-1,'وضعیت در حال بررسی','با شماره سفارش از فروش پیگیری کنید.');
}


// Legacy status-only callers do not have checkout details. Explicitly include
// both fields for live portal rows, even when the payload omitted them.
export function portalQuoteState(q: QuoteState) {
  return {status:q.status, priceValidityDate:q.priceValidityDate,
    customerDecision:q.customerDecision ?? null, items:q.items ?? []};
}
