import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const isolatedDataDir = mkdtempSync(join(tmpdir(), 'crm-module-page-'));
process.env.CRM_DATA_DIR = isolatedDataDir;
process.env.CRM_TEST_MODE = 'true';
delete process.env.CRM_ADMIN_INITIAL_PASSWORD;

const [{ app }, { crmRepo }] = await Promise.all([import('../server.ts'), import('../server/db.ts')]);
let server: ReturnType<typeof app.listen>;
let baseUrl = '';
let token = '';
async function api(path: string) {
  const response = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return { response, body: await response.json() as any };
}

before(async () => {
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server failed to bind');
  baseUrl = `http://127.0.0.1:${address.port}`;
  const setupResponse = await fetch(`${baseUrl}/api/auth/setup-admin`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'Pagination admin', username: 'page-admin', email: 'page-admin@example.invalid', password: 'isolated-page-test-password' }),
  });
  const setup = await setupResponse.json() as any;
  assert.equal(setupResponse.status, 201);
  token = setup.token;
  crmRepo.update((db: any) => {
    const actor = db.users.find((user: any) => user.id === 'usr-primary-admin');
    actor.isPrimaryAdmin = false;
    actor.roleIds = [];
    actor.dataScope = 'own';
    actor.permissionOverrides = { workspace: ['view'], inquiries: ['view', 'edit'], proformas: ['view', 'edit'], orders: ['view'] };
    db.contacts.push({
      id: 'page-contact', name: 'Page customer', type: 'company', ownerUserId: actor.id,
      createdAtDate: '2026-12-17', rawDate: '2026-12-17', updatedAt: '2026-12-17',
    });
    db.orders = Array.from({ length: 30 }, (_, index) => {
      const serial = String(index + 1).padStart(2, '0');
      return { id: `order-page-${serial}`, orderNumber: `SO-${serial}`, channel: index % 2 === 0 ? 'website_sanatpish' : 'phone', contactId: 'page-contact', customerName: 'Page customer', status: 'confirmed', assignedUserId: actor.id, ownerUserId: actor.id, items:[{sku:index===0?'SKU-PAGE-01':'SKU-PAGE-'+serial,title:index===0?'Special gearbox':'Part '+serial,quantity:1}], createdAt: `2026-12-${String(1 + (index % 9)).padStart(2, '0')}T10:00:00.000Z`, updatedAt: `2026-12-${String(1 + (index % 9)).padStart(2, '0')}T10:00:00.000Z` };
    });
    db.shipments.push({id:'shipment-page-01',code:'SHIP-PAGE-01',orderId:'order-page-01',trackingCode:'TRK-PAGE-01',parcelNumber:'PARCEL-PAGE-01'});
    db.inquiries = [
      { id: 'inq-page-1', code: 'INQ-001', status: 'new', channel: 'in_person', customerName: 'Page customer', contactId: 'page-contact', assignedUserId: actor.id, assignedExpert: 'Pagination admin', createdAt: '2026-12-17T10:00:00.000Z', items: [] },
      { id: 'inq-site-mirror', code: 'INQ-SITE-MIRROR', status: 'new', channel: 'website_sanatpish', externalId: 'SITE-REQ-77', customerName: 'Duplicate site row', contactId: 'page-contact', assignedUserId: actor.id, createdAt: '2026-12-17T11:00:00.000Z', items: [] },
      { id: 'inq-page-hidden', code: 'INQ-SECRET', status: 'new', channel: 'phone', customerName: 'Hidden customer', contactId: 'contact-not-owned', assignedUserId: 'usr-other-duplicate-name', createdAt: '2026-12-17T11:30:00.000Z', items: [] },
    ];
    db.proformas.push(
      {
        id: 'pf-site-request', proformaSerial: 77, source: 'website_sanatpish', sourceSystem: 'sanatpish',
        externalInquiryId: 'SITE-REQ-77', externalId: 'SITE-REQ-77', status: 'inquiry_new',
        contactId: 'page-contact', ownerUserId: actor.id, assignedExpert: 'Pagination admin',
        buyer: { name: 'Page customer', companyName: 'Page factory', phone: '09120000000' },
        items: [{ sku: 'PART-7', title: 'Part 7', quantity: 2, unit: 'عدد', unitPrice: 0 }],
        payableAmount: 0, currency: 'TOMAN', createdAt: '2026-12-17T12:00:00.000Z', updatedAt: '2026-12-17T12:00:00.000Z',
      },
      {
        id: 'pf-site-sent', proformaSerial: 78, source: 'website_sanatpish', sourceSystem: 'sanatpish',
        externalInquiryId: 'SITE-REQ-78', externalId: 'SITE-REQ-78', status: 'proforma_sent',
        contactId: 'page-contact', ownerUserId: actor.id, assignedExpert: 'Pagination admin',
        buyer: { name: 'Page customer', companyName: 'Page factory', phone: '09120000000' },
        items: [], payableAmount: 100, currency: 'TOMAN', createdAt: '2026-12-17T12:30:00.000Z', updatedAt: '2026-12-17T12:30:00.000Z',
      },
    );
  });
});

after(() => {
  server?.close();
  rmSync(isolatedDataDir, { recursive: true, force: true });
});

test('orders are truly separated by channel and searchable by product SKU and shipment tracking',async()=>{
 const website=await api('/api/crm/modules/orders?page=1&pageSize=50&channelGroup=website');
 const direct=await api('/api/crm/modules/orders?page=1&pageSize=50&channelGroup=direct');
 assert.equal(website.body.total,15);
 assert.equal(direct.body.total,15);
 assert.ok(website.body.data.every((row:any)=>row.channel==='website_sanatpish'));
 assert.ok(direct.body.data.every((row:any)=>row.channel==='phone'));
 const bySku=await api('/api/crm/modules/orders?page=1&pageSize=10&q=SKU-PAGE-01');
 assert.equal(bySku.body.total,1);assert.equal(bySku.body.data[0].id,'order-page-01');
 const byTracking=await api('/api/crm/modules/orders?page=1&pageSize=10&q=TRK-PAGE-01');
 assert.equal(byTracking.body.total,1);assert.equal(byTracking.body.data[0].id,'order-page-01');
});

test('inquiry workspace returns scoped visible pages and combines website requests by their exact CRM ID', async () => {
  const page = await api('/api/crm/modules/inquiries?page=1&pageSize=1&sort=createdAt&direction=desc&status=open');
  assert.equal(page.response.status, 200);
  assert.equal(page.body.page, 1);
  assert.equal(page.body.pageSize, 1);
  assert.equal(page.body.total, 3);
  assert.equal(page.body.data.length, 1);

  const actionQueue = await api('/api/crm/modules/inquiries?page=1&pageSize=25&status=needs_action');
  assert.equal(actionQueue.body.total, 2);
  const waitingCustomer = await api('/api/crm/modules/inquiries?page=1&pageSize=25&channel=website_sanatpish&q=SITE-REQ-78&status=needs_action');
  assert.equal(waitingCustomer.body.total, 0, 'sent quotes waiting for customer are not presented as seller action');

  const website = await api('/api/crm/modules/inquiries?page=1&pageSize=25&channel=website_sanatpish&q=SITE-REQ-77');
  assert.equal(website.response.status, 200);
  assert.equal(website.body.total, 1);
  assert.equal(website.body.data[0].sourceRecordType, 'website_proforma');
  assert.equal(website.body.data[0].sourceRecordId, 'pf-site-request');
  assert.equal(website.body.data[0].code, 'SITE-REQ-77');
  assert.equal(website.body.data[0].items[0].sku, 'PART-7');
  assert.equal(JSON.stringify(website.body).includes('shareToken'), false);

  const leaked = await api('/api/crm/modules/inquiries?q=INQ-SECRET');
  assert.equal(leaked.body.total, 0);
});

test('CRM list endpoints apply search, filter, sort and page slicing before returning data while preserving RBAC', async () => {
  const page = await api('/api/crm/modules/orders?page=2&pageSize=10&q=Page&status=confirmed&sort=orderNumber&direction=desc');
  assert.equal(page.response.status, 200);
  assert.equal(page.body.total, 30);
  assert.equal(page.body.page, 2);
  assert.equal(page.body.data.length, 10);
  assert.deepEqual(page.body.data.map((order: any) => order.orderNumber), ['SO-20', 'SO-19', 'SO-18', 'SO-17', 'SO-16', 'SO-15', 'SO-14', 'SO-13', 'SO-12', 'SO-11']);

  const forbidden = await api('/api/crm/modules/shipments?page=1&pageSize=10');
  assert.equal(forbidden.response.status, 403, 'paginated endpoints must keep module permission checks');
});


test('bootstrap delta skips sanitization payload when the authorized snapshot revision is unchanged', async () => {
  const firstResponse = await fetch(`${baseUrl}/api/crm/bootstrap?delta=1`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-CRM-Known-Sections': '{}',
    },
  });
  assert.equal(firstResponse.status, 200);
  const first = await firstResponse.json() as any;
  assert.equal(first.ok, true);
  assert.ok(first.data?.meta?.updatedAt);
  assert.ok(first.hashes && Object.keys(first.hashes).length > 0);

  const invalidHintResponse = await fetch(`${baseUrl}/api/crm/bootstrap?delta=1`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-CRM-Known-Version': String(first.data.meta.updatedAt),
      'X-CRM-Known-Sections': '{}',
    },
  });
  assert.equal(invalidHintResponse.status, 200);
  const invalidHint = await invalidHintResponse.json() as any;
  assert.ok(invalidHint.data?.meta?.updatedAt, 'empty hash hints must fall back to a complete authorized snapshot');

  const secondResponse = await fetch(`${baseUrl}/api/crm/bootstrap?delta=1`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-CRM-Known-Version': String(first.data.meta.updatedAt),
      'X-CRM-Known-Sections': JSON.stringify(first.hashes),
    },
  });
  assert.equal(secondResponse.status, 200);
  const second = await secondResponse.json() as any;
  assert.ok(second.data && typeof second.data === 'object' && !Array.isArray(second.data));
  assert.ok(
    Object.values(second.data).every((value) => Array.isArray(value) && value.length === 0),
    'an unchanged snapshot must return no changed collection rows',
  );
  assert.deepEqual(second.hashes, first.hashes);
});

test('channelGroup isolates website, direct and other requests before pagination', async () => {
  const online = await api('/api/crm/modules/inquiries?channelGroup=website&pageSize=1');
  assert.equal(online.response.status, 200);
  assert.equal(online.body.total, 2);
  assert.ok(online.body.data.every((row: any) => row.channel === 'website_sanatpish'));
  const direct = await api('/api/crm/modules/inquiries?channelGroup=direct&pageSize=25');
  assert.equal(direct.response.status, 200);
  assert.equal(direct.body.total, 1);
  assert.equal(direct.body.data[0].id, 'inq-page-1');
  const other = await api('/api/crm/modules/inquiries?channelGroup=other&pageSize=25');
  assert.equal(other.response.status, 200);
  assert.equal(other.body.total, 0);
});
test('global search never returns records from modules without view permission', async () => {
  const response = await api('/api/crm/global-search?q=Page');
  assert.equal(response.response.status, 200);
  assert.ok(response.body.data.some((row: any) => row.module === 'orders'));
  assert.ok(response.body.data.every((row: any) => row.module !== 'contacts' && row.module !== 'deals'));
});

test('contact filters work across the whole authorized collection before pagination', async () => {
  crmRepo.update((db: any) => {
    const actor = db.users.find((user: any) => user.id === 'usr-primary-admin');
    actor.permissionOverrides.contacts = ['view'];
    const contact = db.contacts.find((row: any) => row.id === 'page-contact');
    contact.priceListId = 'price-filter-test';
    contact.paymentProfile = { allowedMethods: ['credit'] };
    contact.portalAccount = { enabled: true };
    db.contacts.push({
      id: 'contact-page-other', name: 'Other company', type: 'company', ownerUserId: actor.id,
      priceListId: 'price-different', paymentProfile: { allowedMethods: ['cash'] },
      portalAccount: { enabled: false },
      createdAtDate: '2026-12-17', rawDate: '2026-12-17', updatedAt: '2026-12-17',
    });
  });
  const match = await api('/api/crm/modules/contacts?priceListId=price-filter-test&paymentMethod=credit&portalStatus=active&pageSize=1');
  assert.equal(match.response.status, 200);
  assert.equal(match.body.total, 1);
  assert.equal(match.body.data[0].id, 'page-contact');
});

test('order channel filter and proforma origin filter operate before pagination', async () => {
  const orders = await api('/api/crm/modules/orders?channelGroup=website&pageSize=1');
  assert.equal(orders.response.status, 200);
  assert.equal(orders.body.total, 15);
  assert.equal(orders.body.data[0].channel, 'website_sanatpish');
  const direct = await api('/api/crm/modules/orders?channelGroup=direct&pageSize=1');
  assert.equal(direct.body.total, 15);
  assert.equal(direct.body.data[0].channel, 'phone');
  const source = await api('/api/crm/modules/proformas?source=website_sanatpish&q=Page%20factory&pageSize=1');
  assert.equal(source.response.status, 200);
  assert.equal(source.body.total, 2);
  assert.equal(source.body.data[0].source, 'website_sanatpish');
});
