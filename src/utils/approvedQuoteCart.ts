import { parseQuotePaymentPolicy } from '../../crm/server/quotePaymentPolicy';

/** Exact document amounts in their original currency. Never recompute using
 * catalogue prices, browser discounts, or a guessed rial/toman conversion. */
export function approvedQuoteCart(quote: any, customerId: string | undefined, now = Date.now()) {
  const d = quote?.sepidarDocument;
  const policy = parseQuotePaymentPolicy(quote?.crmPaymentPolicy);
  if (!customerId || quote?.customerId !== customerId || quote.status !== 'approved' ||
      quote.customerDecision !== 'accepted' || quote.convertedOrderId || !policy ||
      !d || d.source !== 'sepidar' || d.type !== 'proforma' || !d.id ||
      d.relatedInquiryReference !== quote.id || !['IRR','TOMAN'].includes(d.currency)) return null;
  const due = String(d.dueDate || '');
  const expiry = /^\d{4}-\d{2}-\d{2}$/.test(due) ? Date.parse(due+'T23:59:59+03:30') : Date.parse(due);
  if (!Number.isFinite(expiry) || expiry <= now || !Array.isArray(d.lines) || !d.lines.length || d.lines.length > 100) return null;
  const validAmount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  if (!validAmount(d.totalAmount) || !validAmount(d.subtotal) || !validAmount(d.taxAmount) ||
      !Number.isSafeInteger(d.subtotal+d.taxAmount) || d.subtotal+d.taxAmount !== d.totalAmount) return null;
  let subtotal = 0;
  for (const line of d.lines) {
    if (!line || typeof line.sku !== 'string' || !line.sku.trim() || typeof line.title !== 'string' ||
      !Number.isSafeInteger(line.quantity) || line.quantity < 1 ||
      !validAmount(line.unitPrice) || !validAmount(line.totalAmount)) return null;
    subtotal += line.totalAmount;
    if (!Number.isSafeInteger(subtotal)) return null;
  }
  if (subtotal !== d.subtotal) return null;
  return { document: d as { id:string;number:string;currency:'IRR'|'TOMAN';subtotal:number;taxAmount:number;totalAmount:number;dueDate:string;lines:{sku:string;title:string;quantity:number;unit:string;unitPrice:number;totalAmount:number}[] }, policy };
}
