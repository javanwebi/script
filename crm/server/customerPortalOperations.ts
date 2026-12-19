import type { ContactRecord, FinalInvoiceRecord, OrderRecord, ProformaRecord, ShipmentRecord } from './db.ts';

export class CustomerPortalOwnershipError extends Error {
  constructor(public readonly status: number, public readonly code: 'CUSTOMER_NOT_LINKED' | 'CUSTOMER_LINK_AMBIGUOUS') {
    super(code);
  }
}

type DbShape = {
  contacts: ContactRecord[];
  orders: OrderRecord[];
  shipments: ShipmentRecord[];
  proformas?: ProformaRecord[];
  finalInvoices?: FinalInvoiceRecord[];
};
type OperationQuery = { resource: 'orders' | 'shipments'; page: number; pageSize: number; q: string; status: string; sort: 'recent' | 'oldest' | 'number' };

export function isPortalCustomerKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (/^crm:[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(value)) return true;
  return /^profile:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

const contains = (values: unknown[], q: string) => !q || values.some(value => String(value ?? '').toLocaleLowerCase().includes(q));
const orderTimestamp = (row: OrderRecord, mode: 'createdAt' | 'updatedAt') => {
  const value = Date.parse(row[mode] || row.createdAt || '');
  return Number.isFinite(value) ? value : 0;
};

/** Exact website key -> one active CRM contact -> only operational records linked by real IDs. */
export function customerPortalOperations(db: DbShape, customerKey: string, query: OperationQuery) {
  if (!isPortalCustomerKey(customerKey)) throw new CustomerPortalOwnershipError(404, 'CUSTOMER_NOT_LINKED');
  const contacts = db.contacts.filter(contact =>
    contact.portalAccount?.enabled === true && contact.portalAccount?.status === 'active' &&
    contact.portalAccount?.portalUserId === customerKey
  );
  if (contacts.length > 1) throw new CustomerPortalOwnershipError(409, 'CUSTOMER_LINK_AMBIGUOUS');
  if (!contacts.length) throw new CustomerPortalOwnershipError(404, 'CUSTOMER_NOT_LINKED');
  const contact = contacts[0];
  const q = query.q.trim().toLocaleLowerCase();

  // Only website orders with a unique external ID are addressable from the signed-in site account.
  const candidates = db.orders.filter(order =>
    order.contactId === contact.id && order.sourceSystem === 'sanatpish' &&
    typeof order.externalOrderId === 'string' && order.externalOrderId.trim().length > 0
  );
  const externalIdCounts = new Map<string, number>();
  for (const order of candidates) {
    const externalId = order.externalOrderId!.trim();
    externalIdCounts.set(externalId, (externalIdCounts.get(externalId) || 0) + 1);
  }
  const uniqueOrders = candidates.filter(order => externalIdCounts.get(order.externalOrderId!.trim()) === 1);
  const orderByInternalId = new Map(uniqueOrders.map(order => [order.id, order]));

  if (query.resource === 'orders') {
    const filtered = uniqueOrders.filter(order => {
      if (query.status && ![order.status, order.supplyStatus, order.shippingStatus].includes(query.status as any)) return false;
      return contains([order.orderNumber, order.externalOrderId, order.proformaSerial,
        ...order.items.flatMap(item => [item.sku, item.title])], q);
    }).sort((a, b) => query.sort === 'number'
      ? String(a.orderNumber).localeCompare(String(b.orderNumber), 'fa')
      : query.sort === 'oldest'
        ? orderTimestamp(a, 'createdAt') - orderTimestamp(b, 'createdAt')
        : orderTimestamp(b, 'updatedAt') - orderTimestamp(a, 'updatedAt'));
    const total = filtered.length;
    const offset = (query.page - 1) * query.pageSize;
    const records = filtered.slice(offset, offset + query.pageSize).map(order => {
      const proforma = db.proformas?.find(item => item.id === order.proformaId && item.contactId === contact.id);
      const invoice = db.finalInvoices?.find(item => item.id === order.finalInvoiceId && item.contactId === contact.id);
      const nextAction = order.status === 'cancelled' || order.status === 'returned'
        ? 'برای بررسی این وضعیت با پشتیبانی فروش تماس بگیرید.'
        : order.financialStatus === 'pending_verification'
          ? 'پرداخت شما در انتظار بررسی واحد مالی است.'
          : !['paid', 'credit_approved'].includes(order.financialStatus)
            ? 'روش پرداخت را طبق پیش‌فاکتور تکمیل کنید یا با واحد فروش تماس بگیرید.'
            : order.supplyStatus !== 'ready' && order.supplyStatus !== 'partial_ready'
              ? 'انبار در حال بررسی یا تأمین اقلام است؛ وضعیت بعدی در همین صفحه به‌روز می‌شود.'
              : order.shippingStatus === 'delayed'
                ? 'ارسال با تأخیر مواجه شده است؛ علت و زمان جدید را بررسی کنید یا با پشتیبانی تماس بگیرید.'
                : order.shippingStatus === 'ready_to_ship'
                  ? 'سفارش آماده ارسال یا مراجعه حضوری است؛ روش تحویل ثبت‌شده را دنبال کنید.'
                  : order.shippingStatus === 'partially_shipped'
                    ? 'بخشی از سفارش ارسال شده؛ مرسوله‌های باقی‌مانده جداگانه پیگیری می‌شوند.'
                    : order.shippingStatus === 'shipped'
                      ? 'مرسوله در مسیر است؛ در صورت ثبت کد، آن را نزد شرکت حمل پیگیری کنید.'
                      : order.shippingStatus === 'delivered' || order.status === 'completed'
                        ? 'تحویل سفارش ثبت شده است؛ سابقه در حساب شما باقی می‌ماند.'
                        : 'سفارش در حال آماده‌سازی است؛ برای تغییر یا پیگیری با فروش تماس بگیرید.';
      return {
        externalOrderId: order.externalOrderId!.trim(), orderNumber: order.orderNumber,
        status: order.status, financialStatus: order.financialStatus, paymentMethod: order.paymentMethod,
        payableAmount: order.payableAmount, currency: order.currency,
        proformaId: proforma?.id || null, proformaSerial: proforma?.proformaSerial || null,
        proformaStatus: proforma?.status || null,
        invoiceNumber: invoice ? `INV-${invoice.invoiceSerial}` : null,
        invoiceDate: invoice?.issueDateJalali || null,
        supplyStatus: order.supplyStatus, shippingStatus: order.shippingStatus,
        requestedDeliveryDate: order.requestedDeliveryDate || null,
        agreedDeliveryDate: order.agreedDeliveryDate || null,
        actualDeliveryDate: order.actualDeliveryDate || null,
        nextAction, updatedAt: order.updatedAt,
        items: order.items.map(item => ({ sku: item.sku, title: item.title, quantity: item.quantity,
          suppliedQuantity: item.suppliedQuantity, shippedQuantity: item.shippedQuantity, supplyStatus: item.supplyStatus })),
      };
    });
    return { customerKey, resource: query.resource, page: query.page, pageSize: query.pageSize, total, records };
  }

  const candidateShipments = new Map<string, ShipmentRecord[]>();
  for (const shipment of db.shipments) {
    if (shipment.contactId !== contact.id || !orderByInternalId.has(shipment.orderId)) continue;
    const group = candidateShipments.get(shipment.id) || [];
    group.push(shipment);
    candidateShipments.set(shipment.id, group);
  }
  const filtered = [...candidateShipments.values()].filter(group => group.length === 1).map(group => group[0]).filter(shipment => {
    const order = orderByInternalId.get(shipment.orderId)!;
    return (!query.status || shipment.status === query.status) && contains([
      shipment.code, shipment.orderNumber, shipment.trackingCode, shipment.carrierName,
      order.externalOrderId, ...shipment.items.flatMap(item => [item.sku, item.title]),
    ], q);
  }).sort((a, b) => query.sort === 'number'
    ? String(a.code).localeCompare(String(b.code), 'fa')
    : query.sort === 'oldest'
      ? (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0)
      : (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0));
  const total = filtered.length;
  const offset = (query.page - 1) * query.pageSize;
  const records = filtered.slice(offset, offset + query.pageSize).map(shipment => ({
    id: shipment.id, code: shipment.code,
    externalOrderId: orderByInternalId.get(shipment.orderId)!.externalOrderId!.trim(),
    orderNumber: shipment.orderNumber, method: shipment.method,
    carrierName: shipment.carrierName || null, trackingCode: shipment.trackingCode || null,
    status: shipment.status, delayReason: shipment.status === 'delayed' ? shipment.delayReason || null : null,
    isPartial: shipment.isPartial === true, requestedDeliveryDate: shipment.requestedDeliveryDate || null,
    agreedDeliveryDate: shipment.agreedDeliveryDate || null, actualDeliveredDate: shipment.actualDeliveredDate || null,
    createdAt: shipment.createdAt,
    updatedAt: shipment.updatedAt,
    items: shipment.items.map(item => ({ sku: item.sku, title: item.title, quantity: item.quantity })),
  }));
  return { customerKey, resource: query.resource, page: query.page, pageSize: query.pageSize, total, records };
}
