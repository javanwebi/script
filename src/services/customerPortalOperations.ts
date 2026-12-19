export interface CustomerOperationalItem {
  sku: string;
  title: string;
  quantity: number;
  suppliedQuantity: number;
  shippedQuantity: number;
  supplyStatus: string;
}
export interface CustomerOperationalOrder {
  externalOrderId: string;
  orderNumber: string;
  status: string;
  financialStatus: string;
  paymentMethod: string;
  payableAmount: number;
  currency?: string | null;
  proformaId: string | null;
  proformaSerial: number | null;
  proformaStatus: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  supplyStatus: string;
  shippingStatus: string;
  requestedDeliveryDate: string | null;
  agreedDeliveryDate: string | null;
  actualDeliveryDate: string | null;
  nextAction: string;
  updatedAt: string;
  items: CustomerOperationalItem[];
}
export interface CustomerOperationalShipment {
  id: string;
  code: string;
  externalOrderId: string;
  orderNumber: string;
  method: string;
  carrierName: string | null;
  trackingCode: string | null;
  status: string;
  delayReason: string | null;
  isPartial: boolean;
  requestedDeliveryDate: string | null;
  agreedDeliveryDate: string | null;
  actualDeliveredDate: string | null;
  createdAt: string;
  updatedAt: string;
  items: { sku: string; title: string; quantity: number }[];
}
export type CustomerOperationalRecord = CustomerOperationalOrder | CustomerOperationalShipment;
export type CustomerOperationalResult = {
  state: 'ready' | 'empty' | 'unlinked';
  resource: 'orders' | 'shipments';
  page: number;
  pageSize: number;
  total: number;
  records: CustomerOperationalRecord[];
};
export type CustomerOperationsQuery = {
  resource: 'orders' | 'shipments'; page: number; pageSize: number; q: string; status: string; sort: 'recent' | 'oldest' | 'number';
};
const isText = (value: unknown, max = 500) => typeof value === 'string' && value.length <= max;
const isAmount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isNullableText = (value: unknown, max = 240) => value === null || isText(value, max);
function validOrder(row: any): row is CustomerOperationalOrder {
  return row && typeof row === 'object' && isText(row.externalOrderId, 180) && row.externalOrderId.length > 0 &&
    isText(row.orderNumber, 80) && isText(row.status, 40) && isText(row.financialStatus, 40) && isText(row.paymentMethod, 40) &&
    isAmount(row.payableAmount) && (row.currency === undefined || row.currency === null || isText(row.currency, 16)) && isText(row.supplyStatus, 40) &&
    isText(row.shippingStatus, 40) && isText(row.updatedAt, 80) && isText(row.nextAction, 500) &&
    ['requestedDeliveryDate', 'agreedDeliveryDate', 'actualDeliveryDate', 'proformaId', 'proformaStatus', 'invoiceNumber', 'invoiceDate'].every(key => isNullableText(row[key], 120)) &&
    (row.proformaSerial === null || Number.isSafeInteger(row.proformaSerial) && row.proformaSerial >= 0) && Array.isArray(row.items) &&
    row.items.length <= 100 && row.items.every((item: any) => item && isText(item.sku, 120) && isText(item.title, 240) &&
      isAmount(item.quantity) && isAmount(item.suppliedQuantity) && isAmount(item.shippedQuantity) && isText(item.supplyStatus, 40));
}
function validShipment(row: any): row is CustomerOperationalShipment {
  return row && typeof row === 'object' && isText(row.id, 120) && isText(row.code, 80) && isText(row.externalOrderId, 180) &&
    isText(row.orderNumber, 80) && isText(row.method, 40) && isText(row.status, 40) && typeof row.isPartial === 'boolean' &&
    isText(row.createdAt, 80) && Number.isFinite(Date.parse(row.createdAt)) && isText(row.updatedAt, 80) && Array.isArray(row.items) && row.items.length <= 100 && row.items.every((item: any) =>
      item && isText(item.sku, 120) && isText(item.title, 240) && isAmount(item.quantity));
}

export async function fetchCustomerPortalOperations(query: CustomerOperationsQuery, signal?: AbortSignal): Promise<CustomerOperationalResult> {
  const params = new URLSearchParams({ resource: query.resource, page: String(query.page), pageSize: String(query.pageSize), sort: query.sort });
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  let response: Response;
  try {
    response = await fetch(`/api/portal/operations?${params.toString()}`, {
      method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('CUSTOMER_OPERATIONS_DISCONNECTED');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) throw new Error(String(body?.code || `HTTP_${response.status}`));
  if (!['ready', 'empty', 'unlinked'].includes(body.state) || body.resource !== query.resource || body.page !== query.page ||
      body.pageSize !== query.pageSize || !Number.isSafeInteger(body.total) || body.total < 0 ||
      (body.state === 'ready' && body.total === 0) || (body.state === 'empty' && body.total !== 0) ||
      (body.state === 'unlinked' && (body.total !== 0 || body.records?.length !== 0)) || !Array.isArray(body.records) ||
      body.records.length > query.pageSize || !body.records.every(query.resource === 'orders' ? validOrder : validShipment))
    throw new Error('CUSTOMER_OPERATIONS_RESPONSE_INVALID');
  const recordIds = body.records.map((row: any) => query.resource === 'orders' ? row.externalOrderId : row.id);
  if (new Set(recordIds).size !== recordIds.length) throw new Error('CUSTOMER_OPERATIONS_RESPONSE_INVALID');
  return body as CustomerOperationalResult;
}
