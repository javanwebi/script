import type { ContactRecord, OrderRecord, ShipmentRecord } from './db.ts';

export class CustomerPortalOwnershipError extends Error {
  constructor(public readonly status: number, public readonly code: 'CUSTOMER_NOT_LINKED' | 'CUSTOMER_LINK_AMBIGUOUS') {
    super(code);
  }
}

type DbShape = {
  contacts: ContactRecord[];
  orders: OrderRecord[];
  shipments: ShipmentRecord[];
};

export function isPortalCustomerKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (/^crm:[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(value)) return true;
  return /^profile:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/** Exact website key -> one active CRM contact -> only operational records linked by real IDs. */
export function customerPortalOperations(db: DbShape, customerKey: string) {
  if (!isPortalCustomerKey(customerKey)) throw new CustomerPortalOwnershipError(404, 'CUSTOMER_NOT_LINKED');
  const contacts = db.contacts.filter(contact =>
    contact.portalAccount?.enabled === true &&
    contact.portalAccount?.status === 'active' &&
    contact.portalAccount?.portalUserId === customerKey
  );
  if (contacts.length > 1) throw new CustomerPortalOwnershipError(409, 'CUSTOMER_LINK_AMBIGUOUS');
  if (!contacts.length) throw new CustomerPortalOwnershipError(404, 'CUSTOMER_NOT_LINKED');
  const contact = contacts[0];

  // CRM orders without the website's stable external order ID cannot be safely shown in that website account.
  const candidates = db.orders.filter(order =>
    order.contactId === contact.id && order.sourceSystem === 'sanatpish' &&
    typeof order.externalOrderId === 'string' && order.externalOrderId.trim().length > 0
  );
  const orderIdCounts = new Map<string, number>();
  for (const order of candidates) {
    const externalId = order.externalOrderId!.trim();
    orderIdCounts.set(externalId, (orderIdCounts.get(externalId) || 0) + 1);
  }
  const uniqueOrders = candidates
    .filter(order => orderIdCounts.get(order.externalOrderId!.trim()) === 1)
    .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))
    .slice(0, 100);
  const orders = uniqueOrders.map(order => ({
      externalOrderId: order.externalOrderId!.trim(),
      orderNumber: order.orderNumber,
      status: order.status,
      supplyStatus: order.supplyStatus,
      shippingStatus: order.shippingStatus,
      requestedDeliveryDate: order.requestedDeliveryDate || null,
      agreedDeliveryDate: order.agreedDeliveryDate || null,
      actualDeliveryDate: order.actualDeliveryDate || null,
      updatedAt: order.updatedAt,
      items: order.items.map(item => ({
        sku: item.sku,
        title: item.title,
        quantity: item.quantity,
        suppliedQuantity: item.suppliedQuantity,
        shippedQuantity: item.shippedQuantity,
        supplyStatus: item.supplyStatus,
      })),
    }));
  const includedOrderIds = new Set(uniqueOrders.map(order => order.id));

  const shipmentsById = new Map<string, ShipmentRecord[]>();
  for (const shipment of db.shipments) {
    if (shipment.contactId !== contact.id || !includedOrderIds.has(shipment.orderId)) continue;
    const previous = shipmentsById.get(shipment.id) || [];
    previous.push(shipment);
    shipmentsById.set(shipment.id, previous);
  }
  const shipments = [...shipmentsById.values()]
    .filter(group => group.length === 1)
    .map(([shipment]) => ({
      id: shipment.id,
      code: shipment.code,
      externalOrderId: candidates.find(order => order.id === shipment.orderId)!.externalOrderId!.trim(),
      orderNumber: shipment.orderNumber,
      method: shipment.method,
      carrierName: shipment.carrierName || null,
      trackingCode: shipment.trackingCode || null,
      status: shipment.status,
      delayReason: shipment.status === 'delayed' ? shipment.delayReason || null : null,
      isPartial: shipment.isPartial === true,
      requestedDeliveryDate: shipment.requestedDeliveryDate || null,
      agreedDeliveryDate: shipment.agreedDeliveryDate || null,
      actualDeliveredDate: shipment.actualDeliveredDate || null,
      updatedAt: shipment.updatedAt,
      items: shipment.items.map(item => ({ sku: item.sku, title: item.title, quantity: item.quantity })),
    }));

  return { customerKey, orders, shipments };
}
