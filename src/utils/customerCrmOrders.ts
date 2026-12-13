import type { OrderStatus } from '../types';

export interface CustomerOrderItem {
  requestedDeliveryDate?: string;
  deliveryNotes?: string;
  id: string;
  orderNumber: string;
  date: string;
  status: OrderStatus;
  paymentStatus: string;
  paymentMethod: string;
  paymentRef: string;
  shippingMethod: string;
  trackingCode: string;
  totalAmount: number;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  invoiceDocumentUrl?: string | null;
  invoiceStamped?: boolean;
  receiverName: string;
  receiverAddress: string;
  items: { code: string; name: string; quantity: number; unit: string; unitPrice: number }[];
}

const statuses = new Set<OrderStatus>(['registered', 'processing', 'shipped', 'delivered', 'cancelled']);
const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const str = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

function invoiceHref(value: unknown): string | null {
  const url = str(value);
  try {
    if (url.startsWith('/') && !url.startsWith('//') && !url.includes('\\')) return url;
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** Client view model. The real ownership check is on the runtime API. */
export function projectCustomerCrmOrders(rows: readonly unknown[], customerId?: string, database = false): CustomerOrderItem[] {
  if (!database || !customerId || !Array.isArray(rows)) return [];
  return rows.flatMap(input => {
    const row = record(input);
    if (!row || row.customerId !== customerId || !str(row.quoteCheckoutId) || !str(row.sourceDocumentId) || !str(row.paymentVerifiedAt)) return [];
    const id = str(row.id), orderNumber = str(row.orderNumber), date = str(row.createdAt);
    const status = row.status as OrderStatus, totalAmount = num(row.finalAmount);
    if (!id || !orderNumber || !Number.isFinite(Date.parse(date)) || !statuses.has(status) || totalAmount === null) return [];
    const invoiceVerified = row.invoiceWorkflow === 'sepidar_invoice_verified' && Boolean(str(row.sepidarInvoiceId));
    const paymentMethod = str(row.paymentMethod);
    const paymentStatus = paymentMethod === 'online' && row.paymentStatus === 'paid' ? 'paid'
      : paymentMethod === 'credit' && row.paymentStatus === 'credit_approved' ? 'credit_approved'
      : paymentMethod === 'check' && row.checkDecision === 'approved' && row.paymentStatus !== 'refunded' ? 'check_approved'
      : row.paymentStatus === 'refunded' ? 'refunded' : 'pending_review';
    const items = (Array.isArray(row.items) ? row.items : []).flatMap(input => {
      const item = record(input);
      if (!item) return [];
      const quantity = num(item.quantity), unitPrice = num(item.unitPrice);
      const code = str(item.productCode), name = str(item.productName);
      return code && name && quantity !== null && quantity > 0 && unitPrice !== null
        ? [{code,name,quantity,unit:str(item.unit),unitPrice}] : [];
    });
    return [{
      id, orderNumber, date, status, paymentStatus, paymentMethod,
      paymentRef: '',
      shippingMethod: str(row.shippingMethod) || str(row.carrier),
      trackingCode: (status === 'shipped' || status === 'delivered') ? str(row.trackingCode) || str(row.trackingNumber) : '',
      receiverName: str(row.recipientName) || str(row.customerName),
      receiverAddress: str(row.shippingAddress),
      requestedDeliveryDate: str(row.requestedDeliveryDate) || undefined,
      deliveryNotes: str(row.deliveryNotes) || undefined,
      invoiceNumber: invoiceVerified ? str(row.invoiceNumber) || null : null,
      invoiceDate: invoiceVerified ? str(row.invoiceDate) || null : null,
      invoiceDocumentUrl: invoiceVerified ? invoiceHref(row.invoiceDocumentUrl) : null,
      invoiceStamped: invoiceVerified && row.invoiceStamped === true,
      totalAmount, items,
    }];
  });
}
