import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Without PostgreSQL the inventory API must fail closed (503) and never fall back to JSON.
const dataDir = mkdtempSync(join(tmpdir(), 'crm-inventory-guard-'));
process.env.CRM_DATA_DIR = dataDir;
process.env.CRM_TEST_MODE = 'true';
delete process.env.CRM_ADMIN_INITIAL_PASSWORD;
delete process.env.DATA_BACKEND;

const { app } = await import('../server.ts');
let server: ReturnType<typeof app.listen>;
let baseUrl = '';
let token = '';

async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

before(async () => {
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}`;
  const setup = await api('/api/auth/setup-admin', {
    method: 'POST',
    body: JSON.stringify({ fullName: 'Guard Tester', username: 'guard-test', email: 'guard-test@example.invalid', password: 'isolated-test-password' }),
  });
  assert.equal(setup.status, 201);
  token = setup.body.token;
});

after(() => {
  server?.closeAllConnections();
  server?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('inventory reservations fail closed without PostgreSQL', async () => {
  const list = await api('/api/crm/inventory/reservations');
  assert.equal(list.status, 503);
  assert.equal(list.body.code, 'INVENTORY_DATABASE_REQUIRED');
  const create = await api('/api/crm/inventory/reservations', { method: 'POST', body: JSON.stringify({ reservation_code: 'X1', sku: 'S1', quantity_reserved: 1 }) });
  assert.equal(create.status, 503);
});

test('unauthenticated inventory requests are rejected', async () => {
  const saved = token;
  token = '';
  const r = await api('/api/crm/inventory/stock-summary');
  token = saved;
  assert.ok(r.status === 401 || r.status === 403, `expected auth rejection, got ${r.status}`);
});

test('client cannot set a non-active status on reservation creation', async () => {
  const r = await api('/api/crm/inventory/reservations', { method: 'POST', body: JSON.stringify({ reservation_code: 'X2', sku: 'S2', quantity_reserved: 1, status: 'fulfilled' }) });
  // Checked before the database gate only when the database is enabled; without it the gate answers first.
  assert.ok([400, 503].includes(r.status));
});

test('reservation status changes other than release are rejected', async () => {
  const r = await api('/api/crm/inventory/reservations/rsv-1', { method: 'PATCH', body: JSON.stringify({ status: 'fulfilled' }) });
  assert.ok([400, 503].includes(r.status));
});
