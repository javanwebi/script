import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCustomerPortalOperations, resolvePortalCrmCustomerKey } from '../server/db/customerPortalOperationsApi';

const authA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const authB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const identity = (authUserId?: string) => ({ admin: false, staff: false, user: authUserId ? { id: `legacy-${authUserId}`, authUserId, dbRole: 'client', active: true } : undefined, canReadCommerce: false }) as any;
const sqlFor = (rows: Record<string, unknown>[]) => ({ query: async (_sql: string, values?: unknown[]) => { assert.ok(Array.isArray(values)); return { rows }; } });
const orderRecord = (externalOrderId: string) => ({ externalOrderId, orderNumber: 'ORD-1', status: 'confirmed', financialStatus: 'paid', paymentMethod: 'transfer', payableAmount: 100, currency: 'TOMAN', proformaId: null, proformaSerial: null, proformaStatus: null, invoiceNumber: null, invoiceDate: null, supplyStatus: 'ready', shippingStatus: 'delivered', requestedDeliveryDate: null, agreedDeliveryDate: null, actualDeliveryDate: null, nextAction: 'done', updatedAt: '2026-12-17T00:00:00Z', items: [] });
const env = { CRM_PORTAL_API_BASE_URL: 'https://crm.example.test', CRM_WEBSITE_API_KEY: 'server-secret-never-in-browser' } as NodeJS.ProcessEnv;

test('auth_user_id resolves to the existing crm: identity or profile: fallback, and two independent sessions stay isolated', async () => {
  assert.equal(await resolvePortalCrmCustomerKey(identity(authA), sqlFor([{ id: 'cust-a' }])), 'crm:cust-a');
  assert.equal(await resolvePortalCrmCustomerKey(identity(authB), sqlFor([])), `profile:${authB}`);
  const calls: string[] = [];
  const fetchFor = (expected: string) => async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(String(url));
    assert.equal(init?.method, 'GET');
    assert.equal(new Headers(init?.headers).get('x-api-key'), env.CRM_WEBSITE_API_KEY);
    const key = expected.startsWith('crm:') ? expected : expected;
    return Response.json({ ok: true, data: { customerKey: key, resource: 'orders', page: 1, pageSize: 20, total: 1, records: [orderRecord(expected === 'crm:cust-a' ? 'site-a' : 'site-b')] } });
  };
  const a = await loadCustomerPortalOperations(identity(authA), { sql: sqlFor([{ id: 'cust-a' }]), env, fetch: fetchFor('crm:cust-a') as typeof fetch });
  const b = await loadCustomerPortalOperations(identity(authB), { sql: sqlFor([]), env, fetch: fetchFor(`profile:${authB}`) as typeof fetch });
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.deepEqual((a.body.records as any[]).map(row => row.externalOrderId), ['site-a']);
  assert.deepEqual((b.body.records as any[]).map(row => row.externalOrderId), ['site-b']);
  assert.match(calls[0], /crm%3Acust-a\/operations\?resource=orders&/);
  assert.match(calls[1], new RegExp(`profile%3A${authB}\\/operations\\?resource=orders&`));
});

test('invalid session, forged profile ID, and ambiguous auth_user_id relation fail closed before CRM fetch', async () => {
  let calls = 0;
  const fetch = async () => { calls++; return Response.json({}); };
  const invalid = await loadCustomerPortalOperations(identity(), { sql: sqlFor([]), env, fetch: fetch as typeof fetch });
  assert.equal(invalid.status, 401);
  const forged = await loadCustomerPortalOperations(identity('forged-user-id'), { sql: sqlFor([]), env, fetch: fetch as typeof fetch });
  assert.equal(forged.status, 403);
  const ambiguous = await loadCustomerPortalOperations(identity(authA), { sql: sqlFor([{ id: 'a' }, { id: 'b' }]), env, fetch: fetch as typeof fetch });
  assert.equal(ambiguous.status, 409);
  const nonCustomer = await loadCustomerPortalOperations({ ...identity(authA), user: { authUserId: authA, dbRole: 'warehouse_operator', active: true } } as any, { sql: sqlFor([]), env, fetch: fetch as typeof fetch });
  assert.equal(nonCustomer.status, 403);
  assert.equal(calls, 0);
});

test('an unclassified currency remains visible as unknown rather than invalidating otherwise safe linked order data', async () => {
  const result = await loadCustomerPortalOperations(identity(authA), {
    sql: sqlFor([{ id: 'cust-a' }]), env,
    fetch: async () => Response.json({ ok: true, data: {
      customerKey: 'crm:cust-a', resource: 'orders', page: 1, pageSize: 20, total: 1,
      records: [{ ...orderRecord('site-a'), currency: null }],
    } }),
  });
  assert.equal(result.status, 200);
  assert.equal((result.body.records as any[])[0].currency, null);
});

test('CRM linkage absence, mismatched response identity, and disconnected CRM return no private data', async () => {
  const missing = await loadCustomerPortalOperations(identity(authA), { sql: sqlFor([]), env, fetch: async () => new Response(null, { status: 404 }) as Response } as any);
  assert.equal(missing.status, 200); assert.equal(missing.body.state, 'unlinked'); assert.deepEqual(missing.body.records, []);
  const mismatch = await loadCustomerPortalOperations(identity(authA), {
    sql: sqlFor([{ id: 'cust-a' }]), env,
    fetch: async () => Response.json({ ok: true, data: { customerKey: 'crm:somebody-else', resource: 'orders', page: 1, pageSize: 20, total: 1, records: [orderRecord('private')] } }),
  });
  assert.equal(mismatch.status, 502); assert.equal(mismatch.body.code, 'CUSTOMER_OPERATIONS_RESPONSE_INVALID');
  const disconnected = await loadCustomerPortalOperations(identity(authA), { sql: sqlFor([{ id: 'cust-a' }]), env, fetch: async () => { throw new Error('offline'); } });
  assert.equal(disconnected.status, 502); assert.equal(disconnected.body.code, 'CUSTOMER_OPERATIONS_DISCONNECTED');
});
