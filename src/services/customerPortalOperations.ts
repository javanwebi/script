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
  supplyStatus: string;
  shippingStatus: string;
  requestedDeliveryDate: string | null;
  agreedDeliveryDate: string | null;
  actualDeliveryDate: string | null;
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
  updatedAt: string;
  items: { sku: string; title: string; quantity: number }[];
}
export type CustomerOperationalResult = {
  state: 'ready' | 'empty' | 'unlinked';
  orders: CustomerOperationalOrder[];
  shipments: CustomerOperationalShipment[];
};

export async function fetchCustomerPortalOperations(signal?: AbortSignal): Promise<CustomerOperationalResult> {
  let response: Response;
  try {
    response = await fetch('/api/portal/operations', {
      method: 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('CUSTOMER_OPERATIONS_DISCONNECTED');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) throw new Error(String(body?.code || `HTTP_${response.status}`));
  if (!['ready', 'empty', 'unlinked'].includes(body.state) || !Array.isArray(body.orders) || !Array.isArray(body.shipments))
    throw new Error('CUSTOMER_OPERATIONS_RESPONSE_INVALID');
  return body as CustomerOperationalResult;
}
