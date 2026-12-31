import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const isolatedDataDir = mkdtempSync(join(tmpdir(), 'crm-contact-archive-'));
process.env.CRM_DATA_DIR = isolatedDataDir;
process.env.CRM_TEST_MODE = 'true';
delete process.env.CRM_ADMIN_INITIAL_PASSWORD;

const [{ app }, { crmRepo }] = await Promise.all([import('../server.ts'), import('../server/db.ts')]);

let server: ReturnType<typeof app.listen>;
let baseUrl = '';
let token = '';
const actorId = 'usr-primary-admin';

async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

const baseContact = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: `Customer ${id}`, type: 'company', owner: 'Archive Tester', ownerUserId: actorId,
  priceListId: 'pl-grade-a', gradeCode: 'A',
  paymentProfile: { allowedMethods: ['cash'], creditUsed: 0, activeChecksCount: 0, activeChecksAmount: 0 },
  portalAccount: { enabled: false, username: '', status: 'not_created' },
  createdAtDate: '2026-12-17', rawDate: '2026-12-17', updatedAt: '2026-12-17',
  ...extra,
});

before(async () => {
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}`;
  const setup = await api('/api/auth/setup-admin', {
    method: 'POST',
    body: JSON.stringify({ fullName: 'Archive Tester', username: 'archive-test', email: 'archive-test@example.invalid', password: 'isolated-test-password' }),
  });
  assert.equal(setup.status, 201);
  token = setup.body.token;

  crmRepo.update((db: any) => {
    const actor = db.users.find((u: any) => u.id === actorId);
    // Edit-only actor: may change contacts but must not archive them.
    actor.isPrimaryAdmin = false;
    actor.roleIds = [];
    actor.dataScope = 'all';
    actor.permissionOverrides = { workspace: ['view'], contacts: ['view', 'edit'] };
    db.contacts = [
      baseContact('archive-sepidar', { sourceSystem: 'sepidyar_v1', externalId: 'sepidar:t:1', name: 'Synced customer', accountingCode: '10001' }),
      baseContact('archive-manual'),
    ];
  });
});

after(() => {
  server?.closeAllConnections();
  server?.close();
  rmSync(isolatedDataDir, { recursive: true, force: true });
});

test('edit-only actor cannot archive a customer', async () => {
  const r = await api('/api/crm/contacts/archive-manual', {
    method: 'PATCH', body: JSON.stringify({ isArchived: true, archiveReason: 'duplicate' }),
  });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'ARCHIVE_PERMISSION_REQUIRED');
});

test('server-owned fields are rejected with FIELD_NOT_EDITABLE and not written', async () => {
  const r = await api('/api/crm/contacts/archive-manual', {
    method: 'PATCH', body: JSON.stringify({ sourceSystem: 'sepidyar_v1', externalId: 'forged' }),
  });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'FIELD_NOT_EDITABLE');
  assert.ok(r.body.fields.includes('externalId'));
  const stored = crmRepo.read().contacts.find((c: any) => c.id === 'archive-manual');
  assert.equal(stored.externalId, undefined);
});

test('Sepidar-owned fields of a synchronized customer are read-only in the CRM', async () => {
  const r = await api('/api/crm/contacts/archive-sepidar', {
    method: 'PATCH', body: JSON.stringify({ name: 'Renamed locally' }),
  });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'SEPIDAR_FIELD_OWNED');
  const stored = crmRepo.read().contacts.find((c: any) => c.id === 'archive-sepidar');
  assert.equal(stored.name, 'Synced customer');
});

test('CRM-owned fields of a synchronized customer remain editable', async () => {
  const r = await api('/api/crm/contacts/archive-sepidar', {
    method: 'PATCH', body: JSON.stringify({ description: 'VIP follow-up' }),
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.description, 'VIP follow-up');
});

test('archive requires a reason', async () => {
  crmRepo.update((db: any) => {
    db.users.find((u: any) => u.id === actorId).permissionOverrides = { workspace: ['view'], contacts: ['view', 'edit', 'delete'] };
  });
  const r = await api('/api/crm/contacts/archive-manual', {
    method: 'PATCH', body: JSON.stringify({ isArchived: true, archiveReason: '   ' }),
  });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'ARCHIVE_REASON_REQUIRED');
});

test('authorized archive persists metadata and hides the customer from the default list', async () => {
  const r = await api('/api/crm/contacts/archive-manual', {
    method: 'PATCH', body: JSON.stringify({ isArchived: true, archiveReason: 'duplicate record' }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.data.isArchived, true);
  assert.equal(r.body.data.archiveReason, 'duplicate record');
  assert.ok(r.body.data.archivedAt);

  const active = await api('/api/crm/contacts');
  assert.ok(!active.body.data.some((c: any) => c.id === 'archive-manual'));
  const archived = await api('/api/crm/contacts?archived=only');
  assert.ok(archived.body.data.some((c: any) => c.id === 'archive-manual'));
});

test('unarchive clears the archive reason and restores the customer', async () => {
  const r = await api('/api/crm/contacts/archive-manual', {
    method: 'PATCH', body: JSON.stringify({ isArchived: false }),
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.isArchived, false);
  assert.equal(r.body.data.archiveReason, undefined);
});
