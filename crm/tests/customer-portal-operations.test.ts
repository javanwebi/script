import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { customerPortalOperations, CustomerPortalOwnershipError } from '../server/customerPortalOperations.ts';
import type { ContactRecord, OrderRecord, ShipmentRecord } from '../server/db.ts';

const isolatedDataDir = mkdtempSync(join(tmpdir(), 'crm-customer-operations-'));
process.env.CRM_DATA_DIR = isolatedDataDir;
process.env.CRM_TEST_MODE = 'true';
const [{ app }, { crmRepo }, { generateApiKey }] = await Promise.all([
  import('../server.ts'), import('../server/db.ts'), import('../server/security.ts'),
]);

const contact = (id: string, key: string) => ({
  id, externalId: key, sourceSystem: 'sanatpish',
  portalAccount: { enabled: true, status: 'active', portalUserId: key },
}) as unknown as ContactRecord;
const order = (id: string, contactId: string, ext: string, state: Partial<OrderRecord> = {}) => ({
  id, orderNumber: `ORD-${id}`, sourceSystem: 'sanatpish', externalOrderId: ext, contactId,
  status: 'in_progress', supplyStatus: 'partial_ready', shippingStatus: 'partially_shipped',
  requestedDeliveryDate: '2026-12-20', createdAt: '2026-12-10T12:00:00.000Z', updatedAt: '2026-12-17T12:00:00.000Z',
  items: [{ sku: 'SKU-A', title: 'قطعه آزمایشی', quantity: 5, suppliedQuantity: 5, shippedQuantity: 2, supplyStatus: 'ready_for_delivery' }],
  ...state,
}) as OrderRecord;
const shipment = (id: string, contactId: string, orderId: string, state: Partial<ShipmentRecord> = {}) => ({
  id, code: `SHP-${id}`, orderId, orderNumber: `ORD-${orderId}`, contactId,
  method: 'courier', status: 'in_transit', isPartial: true, trackingCode: 'TRACK-123',
  createdAt: '2026-12-11T12:00:00.000Z', updatedAt: '2026-12-17T12:00:00.000Z', items: [{ sku: 'SKU-A', title: 'قطعه آزمایشی', quantity: 2 }],
  ...state,
}) as ShipmentRecord;

const query = (resource: 'orders' | 'shipments', options: Partial<{ page: number; pageSize: number; q: string; status: string; sort: 'recent' | 'oldest' | 'number' }> = {}) => ({ resource, page: 1, pageSize: 20, q: '', status: '', sort: 'recent' as const, ...options });

test('two customer keys resolve to separate CRM records and only their uniquely linked external orders/shipments', () => {
  const db = {
    contacts: [contact('contact-a', 'crm:customer-a'), contact('contact-b', 'profile:11111111-1111-4111-8111-111111111111')],
    orders: [
      order('order-a', 'contact-a', 'site-order-a'),
      order('order-b', 'contact-b', 'site-order-b', { shippingStatus: 'delivered' }),
      order('foreign', 'contact-b', 'site-order-foreign'),
      order('ambiguous-1', 'contact-a', 'duplicate-site-id'),
      order('ambiguous-2', 'contact-a', 'duplicate-site-id'),
    ],
    shipments: [
      shipment('partial-a', 'contact-a', 'order-a'),
      shipment('foreign-order', 'contact-a', 'foreign'),
      shipment('other-customer', 'contact-b', 'order-a'),
      shipment('delivered-b', 'contact-b', 'order-b', { status: 'delivered', isPartial: false, trackingCode: undefined, actualDeliveredDate: '2026-12-17' }),
    ],
  };
  const a = customerPortalOperations(db, 'crm:customer-a', query('orders'));
  assert.deepEqual(a.records.map(row => row.externalOrderId), ['site-order-a']);
  const aShipments = customerPortalOperations(db, 'crm:customer-a', query('shipments'));
  assert.deepEqual(aShipments.records.map(row => row.id), ['partial-a']);
  assert.equal((a.records[0] as any).items[0].shippedQuantity, 2);
  assert.equal((a.records[0] as any).items[0].quantity, 5);
  assert.equal((aShipments.records[0] as any).isPartial, true);
  assert.equal((aShipments.records[0] as any).createdAt, '2026-12-11T12:00:00.000Z');
  const b = customerPortalOperations(db, 'profile:11111111-1111-4111-8111-111111111111', query('orders'));
  assert.deepEqual(b.records.map(row => row.externalOrderId), ['site-order-b', 'site-order-foreign']);
  const bShipments = customerPortalOperations(db, 'profile:11111111-1111-4111-8111-111111111111', query('shipments'));
  assert.deepEqual(bShipments.records.map(row => row.id), ['delivered-b']);
  assert.equal(bShipments.records[0].status, 'delivered');
  assert.equal(bShipments.records[0].actualDeliveredDate, '2026-12-17');
});

test('customer operations applies real pagination, search, status filtering and stable oldest shipment sort', () => {
  const db = { contacts: [contact('contact-a', 'crm:customer-a')], orders: [
    order('order-a', 'contact-a', 'site-alpha', { createdAt: '2026-12-12T00:00:00.000Z' }),
    order('order-b', 'contact-a', 'site-beta', { createdAt: '2026-12-10T00:00:00.000Z' }),
    order('order-c', 'contact-a', 'site-gamma', { status: 'completed', createdAt: '2026-12-11T00:00:00.000Z' }),
  ], shipments: [
    shipment('ship-new', 'contact-a', 'order-a', { createdAt: '2026-12-15T00:00:00.000Z' }),
    shipment('ship-old', 'contact-a', 'order-b', { createdAt: '2026-12-09T00:00:00.000Z' }),
  ] };
  const first = customerPortalOperations(db, 'crm:customer-a', query('orders', { pageSize: 1, sort: 'number' }));
  assert.equal(first.total, 3);
  assert.deepEqual((first.records as any[]).map(row => row.externalOrderId), ['site-alpha']);
  const searched = customerPortalOperations(db, 'crm:customer-a', query('orders', { q: 'gamma', status: 'completed' }));
  assert.deepEqual(searched.records.map(row => row.externalOrderId), ['site-gamma']);
  const oldest = customerPortalOperations(db, 'crm:customer-a', query('shipments', { sort: 'oldest' }));
  assert.deepEqual(oldest.records.map(row => row.id), ['ship-old', 'ship-new']);
});

test('unknown customer keys, forged IDs, inactive/missing links, and ambiguous contact links expose no records', () => {
  const db = { contacts: [contact('contact-a', 'crm:customer-a')], orders: [order('order-a', 'contact-a', 'site-a')], shipments: [shipment('ship-a', 'contact-a', 'order-a')] };
  assert.throws(() => customerPortalOperations(db, 'crm:forged', query('orders')), (error: unknown) => error instanceof CustomerPortalOwnershipError && error.status === 404);
  assert.throws(() => customerPortalOperations(db, 'not-a-customer-key', query('orders')), CustomerPortalOwnershipError);
  assert.throws(() => customerPortalOperations({ ...db, contacts: [...db.contacts, contact('contact-copy', 'crm:customer-a')] }, 'crm:customer-a', query('orders')), (error: unknown) => error instanceof CustomerPortalOwnershipError && error.status === 409);
  const inactive = { ...contact('contact-off', 'crm:customer-off'), portalAccount: { enabled: false, status: 'disabled', portalUserId: 'crm:customer-off' } } as unknown as ContactRecord;
  assert.throws(() => customerPortalOperations({ ...db, contacts: [inactive] }, 'crm:customer-off', query('orders')), (error: unknown) => error instanceof CustomerPortalOwnershipError && error.status === 404);
});

test('CRM operations endpoint requires the private website API key and returns only the exact linked customer records', async () => {
  const key = generateApiKey('sp_live');
  crmRepo.update((db: any) => {
    db.contacts = [contact('contact-a', 'crm:customer-a'), contact('contact-b', 'crm:customer-b')];
    db.orders = [order('order-a', 'contact-a', 'site-a'), order('order-b', 'contact-b', 'site-b')];
    db.shipments = [shipment('shipment-a', 'contact-a', 'order-a'), shipment('shipment-b', 'contact-b', 'order-b')];
    db.websiteIntegration.apiKeys = [{ id: 'test-key', name: 'test', preview: key.preview, hash: key.hash, scopes: ['portal:read'], createdAt: '2026-12-17', isActive: true }];
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const path = '/api/v1/portal/customer/crm%3Acustomer-a/operations';
    const anonymous = await fetch(base + path);
    assert.equal(anonymous.status, 401);
    const fake = await fetch(base + '/api/v1/portal/customer/crm%3Aforged/operations', { headers: { 'x-api-key': key.plaintext } });
    assert.equal(fake.status, 404);
    const response = await fetch(base + path, { headers: { 'x-api-key': key.plaintext } });
    assert.equal(response.status, 200);
    const body = await response.json() as any;
    assert.equal(body.data.customerKey, 'crm:customer-a');
    assert.equal(body.data.resource, 'orders');
    assert.deepEqual(body.data.records.map((row: any) => row.externalOrderId), ['site-a']);
    const shipmentResponse = await fetch(base + path + '?resource=shipments', { headers: { 'x-api-key': key.plaintext } });
    const shipmentBody = await shipmentResponse.json() as any;
    assert.deepEqual(shipmentBody.data.records.map((row: any) => row.id), ['shipment-a']);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(isolatedDataDir, { recursive: true, force: true });
  }
});
