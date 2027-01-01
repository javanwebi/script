import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const isolatedDataDir = mkdtempSync(join(tmpdir(), 'crm-http-security-'));
process.env.CRM_DATA_DIR = isolatedDataDir;
process.env.CRM_TEST_MODE = 'true';
delete process.env.CRM_ADMIN_INITIAL_PASSWORD;

const [{ app }, { crmRepo }] = await Promise.all([
  import('../server.ts'),
  import('../server/db.ts'),
]);

let server: ReturnType<typeof app.listen>;
let baseUrl = '';
let token = '';
const salesUserId = 'usr-primary-admin';

async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const wireBody = await response.text();
  const body = wireBody ? JSON.parse(wireBody) : {};
  return { response, body, wireBytes: Buffer.byteLength(wireBody) };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}`;

  const setup = await api('/api/auth/setup-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'Shared Sales Name', username: 'sales-test', email: 'sales-test@example.invalid', password: 'isolated-test-password' }),
  });
  assert.equal(setup.response.status, 201);
  token = setup.body.token;

  crmRepo.update((db: any) => {
    const actor = db.users.find((user: any) => user.id === salesUserId);
    actor.isPrimaryAdmin = false;
    actor.roleIds = [];
    actor.dataScope = 'own';
    actor.departmentId = 'dept-sales';
    actor.permissionOverrides = {
      workspace: ['view'],
      contacts: ['view', 'edit'],
      inquiries: ['view', 'create'],
      finance: ['view', 'create'],
      staff: ['view', 'create', 'edit'],
      proformas: ['view', 'create', 'edit'],
      orders: ['view', 'create'],
      supply: ['view'],
      shipping: ['view'],
    };
    actor.commercialLimits = {
      maxDiscountPercent: 0,
      minPricePercentOfBase: 100,
      maxDealAmount: 0,
      canApproveCredit: false,
      canApprovePayment: false,
      canIssueFinalInvoice: false,
      canViewFinancials: false,
      canViewCostAndProfit: false,
    };
    db.users.push({
      ...actor,
      id: 'usr-other-duplicate-name',
      username: 'other-sales',
      email: 'other-sales@example.invalid',
      isPrimaryAdmin: false,
      permissionOverrides: {},
      passwordHash: 'not-used-in-this-test',
    });
    db.contacts = [
      {
        id: 'contact-owned', name: 'Owned customer', type: 'company', owner: 'Shared Sales Name',
        ownerUserId: salesUserId, priceListId: 'pl-grade-a', gradeCode: 'A', paymentProfile: { allowedMethods: ['cash'], creditUsed: 0, activeChecksCount: 0, activeChecksAmount: 0 },
        portalAccount: { enabled: true, username: 'customer', status: 'active', portalUserId: 'crm:customer-owned', inviteToken: 'do-not-leak', inviteUrl: 'https://private.invalid/invite' },
        createdAtDate: '2026-12-17', rawDate: '2026-12-17', updatedAt: '2026-12-17', secretExtension: 'do-not-leak',
      },
      {
        id: 'contact-name-only-ambiguous', name: 'Name-only customer', type: 'company', owner: 'Shared Sales Name',
        priceListId: 'pl-grade-a', gradeCode: 'A', paymentProfile: { allowedMethods: ['cash'] },
        portalAccount: { enabled: false, username: '', status: 'not_created' },
        createdAtDate: '2026-12-17', rawDate: '2026-12-17', updatedAt: '2026-12-17',
      },
      {
        id: 'contact-not-owned', name: 'Other customer', type: 'company', owner: 'Shared Sales Name',
        ownerUserId: 'usr-other-duplicate-name', priceListId: 'pl-grade-a', gradeCode: 'A', paymentProfile: { allowedMethods: ['cash'], creditUsed: 0, activeChecksCount: 0, activeChecksAmount: 0 },
        portalAccount: { enabled: false, username: '', status: 'not_created' },
        createdAtDate: '2026-12-17', rawDate: '2026-12-17', updatedAt: '2026-12-17',
      },
    ];
    db.orders = [{ id: 'order-not-owned', assignedUserId: 'usr-other-duplicate-name', status: 'confirmed' }];
    db.payments = [
      {
        id: 'payment-conflicting-parent', contactId: 'contact-owned', orderId: 'order-not-owned',
        amount: 100, currency: 'TOMAN', method: 'cash', legs: [], dataSource: 'crm_manual',
        verificationStatus: 'pending', code: 'PAY-CONFLICT', customerName: 'Owned customer', createdBy: 'Shared Sales Name',
      },
      {
        id: 'payment-entity-conflict', contactId: 'contact-owned', entityType: 'contact', entityId: 'contact-not-owned',
        amount: 100, currency: 'TOMAN', method: 'cash', legs: [], dataSource: 'crm_manual',
        verificationStatus: 'pending', code: 'PAY-ENTITY-CONFLICT', customerName: 'Owned customer', createdBy: 'Shared Sales Name',
      },
      {
        id: 'payment-owned', contactId: 'contact-owned', amount: 100, currency: 'TOMAN', method: 'cash', legs: [],
        dataSource: 'crm_manual', verificationStatus: 'pending', code: 'PAY-OWNED', customerName: 'Owned customer', createdBy: 'Shared Sales Name',
      },
    ];
    db.proformas = [{
      id: 'proforma-owned', proformaSerial: 1, contactId: 'contact-owned', status: 'proforma_sent',
      source: 'manual', ownerUserId: salesUserId, validUntilJalali: '1405/10/30', buyer: { name: 'Owned customer' },
      items: [{id:'quote-fixture-line',sku:'TEST-QUOTE',title:'Test quote item',quantity:1,unit:'عدد',unitPrice:100,discountPercent:0,totalPrice:100}], timeline: [], shareToken: 'private-share-capability', payableAmount: 100, currency: 'TOMAN',
      issueDateJalali: '1405/10/27', validityDays: 3, subtotal: 100, additions: 0, discount: 0,
      taxEnabled: false, taxPercent: 0, taxAmount: 0, salesTermMode: 'cash', allowedPaymentMethods: ['cash'],
      notes: '', includeStampOnFinalInvoice: false, createdAt: '2026-12-17', updatedAt: '2026-12-17',
      secretExtension: 'not-allowed',
    }, {
      id: 'proforma-not-owned', proformaSerial: 2, contactId: 'contact-not-owned', status: 'proforma_sent',
      source: 'manual', ownerUserId: 'usr-other-duplicate-name', validUntilJalali: '1405/10/30',
      buyer: { name: 'Other customer' }, items: [], timeline: [], payableAmount: 100, currency: 'TOMAN',
      issueDateJalali: '1405/10/27', validityDays: 3, subtotal: 100, additions: 0, discount: 0,
      taxEnabled: false, taxPercent: 0, taxAmount: 0, salesTermMode: 'cash', allowedPaymentMethods: ['cash'],
      notes: '', includeStampOnFinalInvoice: false, createdAt: '2026-12-17', updatedAt: '2026-12-17',
    }, {
      id: 'proforma-approved-unpaid', proformaSerial: 3, contactId: 'contact-owned', status: 'customer_approved',
      source: 'manual', ownerUserId: salesUserId, validUntilJalali: '1405/10/30', buyer: { name: 'Owned customer' },
      items: [], timeline: [], payableAmount: 200, currency: 'TOMAN', issueDateJalali: '1405/10/27', validityDays: 3,
      subtotal: 200, additions: 0, discount: 0, taxEnabled: false, taxPercent: 0, taxAmount: 0,
      salesTermMode: 'cash', allowedPaymentMethods: ['cash'], notes: '', includeStampOnFinalInvoice: false,
      createdAt: '2026-12-17', updatedAt: '2026-12-17',
    }];
  });
});

test('staff cannot forge website-origin requests; direct intake remains available', async () => {
  const forged = await api('/api/crm/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel: 'website_sanatpish', customerName: 'Forged website request' }),
  });
  assert.equal(forged.response.status, 403);
  assert.equal(forged.body.code, 'WEBSITE_INQUIRY_SOURCE_PROTECTED');
  const direct = await api('/api/crm/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel: 'phone', customerName: 'Manual phone request' }),
  });
  assert.equal(direct.response.status, 201);
  assert.equal(direct.body.data.channel, 'phone');
});

after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  rmSync(isolatedDataDir, { recursive: true, force: true });
  delete process.env.CRM_DATA_DIR;
  delete process.env.CRM_TEST_MODE;
});

test('HTTP policy middleware resolves route params before routers and denies out-of-scope parent records', async () => {
  const denied = await api('/api/crm/proformas/proforma-not-owned/versions');
  assert.equal(denied.response.status, 403);
  const encodedDenied = await api('/API/CRM/PROFORMAS/%70roforma-not-owned/versions/');
  assert.equal(encodedDenied.response.status, 403);
  const allowed = await api('/api/crm/proformas/proforma-owned/versions');
  assert.equal(allowed.response.status, 200);
  const missing = await api('/api/crm/proformas//versions');
  assert.equal(missing.response.status, 403);
  const encodedStaticSegment = await api('/api/crm/%73taff/roles', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Must remain blocked' }),
  });
  assert.equal(encodedStaticSegment.response.status, 403);
  const encodedApiPrefix = await api('/%61pi/crm/staff/roles', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Encoded API prefix' }),
  });
  assert.equal(encodedApiPrefix.response.status, 403);
  const mixedCaseContacts = await api('/API/CRM/CONTACTS/');
  assert.equal(mixedCaseContacts.response.status, 200);
  assert.equal(mixedCaseContacts.body.data.some((row: any) => row.id === 'contact-not-owned'), false);
});

test('HTTP privileged staff operations fail closed without mutating state at route and handler layers', async () => {
  const rolesBefore = crmRepo.read().roles.length;
  const departmentsBefore = crmRepo.read().departments.length;
  const roleCreate = await api('/API/CRM/STAFF/ROLES/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unauthorized role', permissions: { finance: ['approve_payment'] } }),
  });
  assert.equal(roleCreate.response.status, 403);
  assert.equal(crmRepo.read().roles.length, rolesBefore);

  const departmentCreate = await api('/api/crm/staff/departments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unauthorized department' }),
  });
  assert.equal(departmentCreate.response.status, 403);
  assert.equal(crmRepo.read().departments.length, departmentsBefore);

  const target = crmRepo.read().users.find((user: any) => user.id === salesUserId);
  const originalDepartment = target.departmentId;
  const privilegePatch = await api(`/api/crm/staff/users/${salesUserId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ departmentId: 'dept-management', dataScope: 'all', permissionOverrides: { finance: ['approve_payment'] } }),
  });
  assert.equal(privilegePatch.response.status, 403);
  const after = crmRepo.read().users.find((user: any) => user.id === salesUserId);
  assert.equal(after.departmentId, originalDepartment);
  assert.equal(after.dataScope, 'own');
  assert.deepEqual(after.permissionOverrides.finance, ['view', 'create']);
});

test('HTTP preserves authorized finance, warehouse, sales and administrator reads', async () => {
  assert.equal((await api('/api/crm/contacts')).response.status, 200);
  assert.equal((await api('/api/crm/finance/overview')).response.status, 200);
  assert.equal((await api('/api/crm/supply')).response.status, 200);
  assert.equal((await api('/api/crm/shipments')).response.status, 200);
  crmRepo.update((db: any) => { db.users.find((user: any) => user.id === salesUserId).isPrimaryAdmin = true; });
  const admin = await api('/api/crm/staff');
  assert.equal(admin.response.status, 200);
  crmRepo.update((db: any) => { db.users.find((user: any) => user.id === salesUserId).isPrimaryAdmin = false; });
});

test('HTTP bootstrap revision poll transfers far less than a representative full bootstrap', async (context) => {
  crmRepo.update((db: any) => {
    for (let index = 0; index < 300; index += 1) db.contacts.push({
      id: `perf-contact-${index}`, name: `Customer ${index}`, type: 'company', owner: 'Shared Sales Name',
      ownerUserId: salesUserId, priceListId: 'pl-grade-a', gradeCode: 'A', paymentProfile: { allowedMethods: ['cash'], creditUsed: 0, activeChecksCount: 0, activeChecksAmount: 0 },
      portalAccount: { enabled: false, username: '', status: 'not_created' },
      createdAtDate: '2026-12-17', rawDate: '2026-12-17', updatedAt: '2026-12-17',
    });
  });
  const full = await api('/api/crm/bootstrap');
  const version = await api('/api/crm/bootstrap/version');
  assert.equal(full.response.status, 200);
  assert.equal(full.body.data.contacts.length, 301);
  assert.equal(version.response.status, 200);
  assert.ok(version.wireBytes < full.wireBytes / 10, `revision ${version.wireBytes} B vs full bootstrap ${full.wireBytes} B`);
  let moduleBytes = 0;
  let moduleRequests = 0;
  let moduleTotal = 0;
  let modulePages = 0;
  for (let page = 1; page <= (modulePages || 1); page += 1) {
    const modulePage = await api(`/api/crm/modules/contacts?page=${page}&pageSize=500&sort=name&direction=asc`);
    assert.equal(modulePage.response.status, 200);
    moduleRequests += 1;
    moduleBytes += modulePage.wireBytes;
    moduleTotal = modulePage.body.total;
    modulePages = modulePage.body.totalPages;
  }
  assert.equal(moduleTotal, 301);
  assert.equal(moduleRequests, 1);
  context.diagnostic(`Isolated 301-contact fixture: full bootstrap ${full.wireBytes} B/1 request; contact module pages ${moduleBytes} B/${moduleRequests} requests; revision ${version.wireBytes} B/1 request. Revision is ${(full.wireBytes / version.wireBytes).toFixed(1)}x smaller than full bootstrap.`);
});

test('server revision advances on permission writes and observes atomic changes made by another process', async () => {
  const before = await api('/api/crm/bootstrap/version');
  crmRepo.update((db: any) => { db.users.find((user: any) => user.id === salesUserId).permissionOverrides.inquiries = ['view']; });
  const afterLocalWrite = await api('/api/crm/bootstrap/version');
  assert.notEqual(afterLocalWrite.body.version, before.body.version);

  const externalSnapshot = JSON.parse(JSON.stringify(crmRepo.read()));
  externalSnapshot.meta.updatedAt = new Date(Date.parse(afterLocalWrite.body.version) + 1000).toISOString();
  externalSnapshot.users.find((user: any) => user.id === salesUserId).permissionOverrides.inquiries = ['view', 'edit'];
  const destination = join(isolatedDataDir, 'crm-db.json');
  const temporary = join(isolatedDataDir, 'crm-db.external.tmp');
  writeFileSync(temporary, JSON.stringify(externalSnapshot), 'utf8');
  renameSync(temporary, destination);
  const afterExternalWrite = await api('/api/crm/bootstrap/version');
  assert.notEqual(afterExternalWrite.body.version, afterLocalWrite.body.version);
  assert.ok(Date.parse(afterExternalWrite.body.version) >= Date.parse(externalSnapshot.meta.updatedAt));
  assert.deepEqual(crmRepo.read().users.find((user: any) => user.id === salesUserId).permissionOverrides.inquiries, ['view', 'edit']);
});

test('HTTP module reads enforce scope and permission while paginating, filtering, searching and sorting stably', async () => {
  const firstPage = await api('/api/crm/modules/contacts?page=1&pageSize=2&sort=name&direction=desc');
  assert.equal(firstPage.response.status, 200);
  assert.equal(firstPage.body.total, 301);
  assert.equal(firstPage.body.page, 1);
  assert.equal(firstPage.body.pageSize, 2);
  assert.equal(firstPage.body.data.length, 2);
  assert.ok(firstPage.body.data[0].name.localeCompare(firstPage.body.data[1].name, undefined, { sensitivity: 'base' }) >= 0);

  const searched = await api('/api/crm/modules/contacts?pageSize=100&q=Owned%20customer&type=company');
  assert.equal(searched.response.status, 200);
  assert.equal(searched.body.total, 1);
  assert.deepEqual(searched.body.data.map((row: any) => row.id), ['contact-owned']);

  const payments = await api('/api/crm/modules/payments?page=1&pageSize=10&verificationStatus=pending&sort=amount');
  assert.equal(payments.response.status, 200);
  assert.deepEqual(payments.body.data.map((row: any) => row.id), ['payment-owned']);
  assert.equal(payments.body.total, 1);

  const denied = await api('/api/crm/modules/deals?page=1&pageSize=5');
  assert.equal(denied.response.status, 403);
});

test('HTTP reads use canonical staff IDs, reject duplicate-name ambiguity, and apply response field allowlists', async () => {
  const contacts = await api('/api/crm/contacts');
  assert.equal(contacts.response.status, 200);
  const rows = contacts.body.data;
  assert.equal(rows.some((row: any) => row.id === 'contact-owned'), true);
  assert.equal(rows.some((row: any) => row.id === 'contact-not-owned'), false);
  assert.equal(rows.length, 301);
  assert.equal(rows[0].portalAccount.inviteToken, undefined);
  assert.equal(rows[0].portalAccount.inviteUrl, undefined);
  assert.equal(rows[0].secretExtension, undefined);
  const proformas = await api('/api/crm/proformas');
  assert.equal(proformas.response.status, 200);
  assert.equal(proformas.body.data[0].shareToken, undefined);
  assert.equal(proformas.body.data[0].secretExtension, undefined);
  const issuedLink = await api('/api/crm/proformas/proforma-owned/share-token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
  assert.equal(issuedLink.response.status, 200);
  assert.ok(issuedLink.body.shareToken);
  const oldDecision=crmRepo.read().proformas.find(p=>p.id==='proforma-owned')!.customerDecisionNote;
  crmRepo.update(d=>{d.proformas.find(p=>p.id==='proforma-owned')!.priceValidityDate=new Date(Date.now()-1000).toISOString();});
  const expiredPublic=await api(`/api/public/proformas/${encodeURIComponent(issuedLink.body.shareToken)}/decision`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision:'approve',note:'must not mutate',selectedPaymentMethod:'cash'})});
  assert.equal(expiredPublic.response.status,409);
  assert.equal(expiredPublic.body.code,'PROFORMA_DECISION_CLOSED');
  assert.equal(crmRepo.read().proformas.find(p=>p.id==='proforma-owned')!.customerDecisionNote,oldDecision);
  crmRepo.update(d=>{d.proformas.find(p=>p.id==='proforma-owned')!.priceValidityDate=undefined;});
  const invalidMethod=await api(`/api/public/proformas/${encodeURIComponent(issuedLink.body.shareToken)}/decision`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision:'approve',selectedPaymentMethod:'credit',note:'must not mutate'})});
  assert.equal(invalidMethod.response.status,409);
  assert.equal(invalidMethod.body.code,'PAYMENT_METHOD_NOT_ALLOWED');
  assert.equal(crmRepo.read().proformas.find(p=>p.id==='proforma-owned')!.status,'proforma_sent');
  assert.equal(crmRepo.read().proformas.find(p=>p.id==='proforma-owned')!.customerDecisionNote,oldDecision);
});

test('HTTP child authorization rejects conflicting parent references even when one parent is in scope', async () => {
  for (const id of ['payment-conflicting-parent', 'payment-entity-conflict']) {
    const denied = await api(`/api/crm/finance/payments/${id}/verify`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved', reason: 'test' }),
    });
    assert.equal(denied.response.status, 403);
  }
  const conflictingBody = await api('/api/crm/contacts/contact-owned', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactId: 'contact-not-owned', name: 'must not mutate' }),
  });
  assert.equal(conflictingBody.response.status, 403);
});

test('HTTP financial view does not imply approval and permission managers cannot self-escalate', async () => {
  const viewOnly = await api('/api/crm/finance/payments/payment-owned/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'approved', reason: 'test' }),
  });
  assert.equal(viewOnly.response.status, 403);

  const escalation = await api('/api/crm/staff/roles', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Finance approver', permissions: { finance: ['approve_payment'] }, defaultCommercialLimits: { canApprovePayment: true } }),
  });
  assert.equal(escalation.response.status, 403);

  crmRepo.update((db: any) => {
    const actor = db.users.find((user: any) => user.id === salesUserId);
    actor.permissionOverrides.finance = ['view', 'approve_payment'];
    actor.permissionOverrides.invoices = ['view', 'issue_final_invoice'];
  });
  const approved = await api('/api/crm/finance/payments/payment-owned/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'approved', reason: 'authorized test approval' }),
  });
  assert.equal(approved.response.status, 200);
  assert.equal(approved.body.data.verificationStatus, 'approved');
  const duplicateApproval = await api('/api/crm/finance/payments/payment-owned/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'approved', reason: 'retry' }),
  });
  assert.equal(duplicateApproval.response.status, 200);
  assert.equal(duplicateApproval.body.deduplicated, true);
  const contradictoryDecision = await api('/api/crm/finance/payments/payment-owned/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'rejected', reason: 'conflict' }),
  });
  assert.equal(contradictoryDecision.response.status, 409);
});

test('HTTP commercial journey keeps manual payments pending and makes approvals/payments/orders idempotent', async () => {
  const orphanPayment = await api('/api/crm/finance/payments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customerName: 'نام بدون پرونده', amount: 25, currency: 'TOMAN', method: 'cash' }),
  });
  assert.equal(orphanPayment.response.status, 400);
  assert.equal(orphanPayment.body.code, 'PAYMENT_CUSTOMER_REQUIRED');
  const manualPayment = await api('/api/crm/finance/payments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactId: 'contact-owned', customerName: 'Owned customer', amount: 25, currency: 'TOMAN', method: 'cash' }),
  });
  assert.equal(manualPayment.response.status, 201);
  assert.equal(manualPayment.body.data.dataSource, 'crm_manual');
  assert.equal(manualPayment.body.data.verificationStatus, 'pending');
  const linkedPaymentWithoutCurrency = await api('/api/crm/finance/payments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactId: 'contact-owned', proformaId: 'proforma-owned', customerName: 'Owned customer', amount: 15, method: 'cash' }),
  });
  assert.equal(linkedPaymentWithoutCurrency.response.status, 400);
  assert.equal(linkedPaymentWithoutCurrency.body.code, 'PAYMENT_CURRENCY_REQUIRED');

  const unapprovedOrder = await api('/api/crm/orders/from-proforma/proforma-owned', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentMethod: 'cash' }),
  });
  assert.equal(unapprovedOrder.response.status, 409);
  assert.equal(unapprovedOrder.body.code, 'PROFORMA_APPROVAL_REQUIRED');
  crmRepo.update(d => { d.proformas.find(p => p.id === 'proforma-owned')!.priceValidityDate = new Date(Date.now() - 1_000).toISOString(); });
  const lateApproval = await api('/api/crm/proformas/proforma-owned/customer-action', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'approve' }),
  });
  assert.equal(lateApproval.response.status, 409);
  assert.equal(lateApproval.body.code, 'PROFORMA_EXPIRED');
  crmRepo.update(d => { d.proformas.find(p => p.id === 'proforma-owned')!.priceValidityDate = undefined; });
  const approved = await api('/api/crm/proformas/proforma-owned/customer-action', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'approve' }),
  });
  assert.equal(approved.response.status, 200);
  assert.equal(approved.body.data.status, 'customer_approved');
  const timelineLength = approved.body.data.timeline.length;
  const repeatedApproval = await api('/api/crm/proformas/proforma-owned/customer-action', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'approve' }),
  });
  assert.equal(repeatedApproval.response.status, 200);
  assert.equal(repeatedApproval.body.deduplicated, true);
  assert.equal(repeatedApproval.body.data.timeline.length, timelineLength);

  crmRepo.update((db: any) => {
    const actor = db.users.find((user: any) => user.id === salesUserId);
    actor.permissionOverrides.finance = ['view', 'create', 'approve_payment'];
    actor.permissionOverrides.invoices = ['view', 'issue_final_invoice'];
  });
  const quickSaleWithoutMethod = await api('/api/crm/quick-sale', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ title: 'Test item', quantity: 1, unitPrice: 10 }] }),
  });
  assert.equal(quickSaleWithoutMethod.response.status, 400);
  assert.equal(quickSaleWithoutMethod.body.code, 'PAYMENT_METHOD_REQUIRED');
  const quickSaleUnauthorizedCredit = await api('/api/crm/quick-sale', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentMethod: 'credit', items: [{ title: 'Test item', quantity: 1, unitPrice: 10 }] }),
  });
  assert.equal(quickSaleUnauthorizedCredit.response.status, 422);
  assert.equal(quickSaleUnauthorizedCredit.body.code, 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED');

  const manualPaymentWithoutMethod = await api('/api/crm/finance/payments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactId: 'contact-owned', customerName: 'Owned customer', amount: 10 }),
  });
  assert.equal(manualPaymentWithoutMethod.response.status, 400);
  assert.equal(manualPaymentWithoutMethod.body.code, 'PAYMENT_METHOD_REQUIRED');
  const manualUnauthorizedCheck = await api('/api/crm/finance/payments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactId: 'contact-owned', customerName: 'Owned customer', amount: 10, currency: 'TOMAN', method: 'check' }),
  });
  assert.equal(manualUnauthorizedCheck.response.status, 422);
  assert.equal(manualUnauthorizedCheck.body.code, 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED');
  const manualPaymentWithoutCurrency = await api('/api/crm/finance/payments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactId: 'contact-owned', customerName: 'Owned customer', amount: 10, method: 'cash' }),
  });
  assert.equal(manualPaymentWithoutCurrency.response.status, 400);
  assert.equal(manualPaymentWithoutCurrency.body.code, 'PAYMENT_CURRENCY_REQUIRED');

  const omittedMethod = await api('/api/crm/proformas/proforma-owned/confirm-payment', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paidAmount: 100 }),
  });
  assert.equal(omittedMethod.response.status, 422);
  assert.equal(omittedMethod.body.code, 'PAYMENT_METHOD_REQUIRED');
  const unauthorizedCredit = await api('/api/crm/proformas/proforma-owned/confirm-payment', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentMethod: 'credit', paidAmount: 100 }),
  });
  assert.equal(unauthorizedCredit.response.status, 422);
  assert.equal(unauthorizedCredit.body.code, 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED');
  const unauthorizedCheck = await api('/api/crm/proformas/proforma-owned/confirm-payment', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentMethod: 'check', paidAmount: 100 }),
  });
  assert.equal(unauthorizedCheck.response.status, 422);
  assert.equal(unauthorizedCheck.body.code, 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED');
  for (const invalidAmount of [undefined, 0, -1, 1, 101, 'not-a-number']) {
    const invalid = await api('/api/crm/proformas/proforma-owned/confirm-payment', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentMethod: 'cash', paidAmount: invalidAmount }),
    });
    assert.equal(invalid.response.status, 422);
    assert.equal(invalid.body.code, 'PAYMENT_AMOUNT_MISMATCH');
    assert.equal(crmRepo.read().proformas.find(p => p.id === 'proforma-owned')?.status, 'customer_approved');
  }
  crmRepo.update(d => { d.proformas.find(p => p.id === 'proforma-owned')!.priceValidityDate = new Date(Date.now() - 1_000).toISOString(); });
  const latePayment = await api('/api/crm/proformas/proforma-owned/confirm-payment', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentMethod: 'cash', paidAmount: 100 }),
  });
  assert.equal(latePayment.response.status, 409);
  crmRepo.update(d => { d.proformas.find(p => p.id === 'proforma-owned')!.priceValidityDate = undefined; });
  const paymentConfirmation = await api('/api/crm/proformas/proforma-owned/confirm-payment', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentMethod: 'cash', paymentReference: 'test-settlement-ref', paidAmount: 100 }),
  });
  assert.equal(paymentConfirmation.response.status, 200);
  assert.equal(paymentConfirmation.body.data.status, 'payment_completed');
  crmRepo.update((db: any) => { db.proformas.find((p: any) => p.id === 'proforma-owned').selectedPaymentMethod = undefined; });
  const invoiceWithoutExplicitMethod = await api('/api/crm/proformas/proforma-owned/issue-final-invoice', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
  assert.equal(invoiceWithoutExplicitMethod.response.status, 400);
  assert.match(invoiceWithoutExplicitMethod.body.error, /روش پرداخت ثبت نشده/);
  crmRepo.update((db: any) => { db.proformas.find((p: any) => p.id === 'proforma-owned').selectedPaymentMethod = 'cash'; });
  const repeatedPayment = await api('/api/crm/proformas/proforma-owned/confirm-payment', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentMethod: 'cash', paymentReference: 'different-retry', paidAmount: 1 }),
  });
  assert.equal(repeatedPayment.response.status, 200);
  assert.equal(repeatedPayment.body.deduplicated, true);
  assert.equal(repeatedPayment.body.data.paidAmount, 100);

  const order = await api('/api/crm/orders/from-proforma/proforma-owned', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentMethod: 'cash' }),
  });
  assert.equal(order.response.status, 409);
  assert.equal(order.body.code, 'SEPIDAR_V1_STOCK_DATABASE_REQUIRED');
  assert.equal(crmRepo.read().orders.some(o=>o.proformaId==='proforma-owned'),false);
  // Preview cannot create a live order without canonical stock. Seed an already
  // existing historical order only in this isolated JSON fixture to keep the
  // duplicate-order guard covered. The V1 PostgreSQL suite runs actual creation.
  crmRepo.update((db: any) => {
    db.orders.unshift({id:'fixture-existing-paid-order',orderNumber:'ORD-EXISTING-PAID',
      proformaId:'proforma-owned',contactId:'contact-owned',assignedUserId:salesUserId,
      customerName:'Owned customer',status:'confirmed',financialStatus:'paid',
      currency:'TOMAN',payableAmount:100,items:[],history:[],shippingStatus:'not_shipped',supplyStatus:'pending_check'});
  });
  const duplicateOrder = await api('/api/crm/orders/from-proforma/proforma-owned', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
  assert.equal(duplicateOrder.response.status, 409);
  const versionsBefore=crmRepo.read().proformaVersions.filter(v=>v.proformaId==='proforma-owned').length;
  const blockedRevision=await api('/api/crm/proformas/proforma-owned/revision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason:'must not reopen paid quote'})});
  assert.equal(blockedRevision.response.status,409);
  assert.equal(crmRepo.read().proformaVersions.filter(v=>v.proformaId==='proforma-owned').length,versionsBefore);

  const missingOrderMethod = await api('/api/crm/orders/from-proforma/proforma-approved-unpaid', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
  assert.equal(missingOrderMethod.response.status, 400);
  assert.equal(missingOrderMethod.body.code, 'PAYMENT_METHOD_REQUIRED');
  crmRepo.update((db: any) => { db.proformas.find((p: any) => p.id === 'proforma-approved-unpaid').priceValidityDate = new Date(Date.now() - 60_000).toISOString(); });
  const exactExpiredOrder = await api('/api/crm/orders/from-proforma/proforma-approved-unpaid', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentMethod: 'cash' }),
  });
  assert.equal(exactExpiredOrder.response.status, 400);
  assert.equal(exactExpiredOrder.body.code, 'PROFORMA_EXPIRED');
  crmRepo.update((db: any) => { db.proformas.find((p: any) => p.id === 'proforma-approved-unpaid').priceValidityDate = undefined; });
  const unauthorizedCreditOrder = await api('/api/crm/orders/from-proforma/proforma-approved-unpaid', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentMethod: 'credit' }),
  });
  assert.equal(unauthorizedCreditOrder.response.status, 422);
  assert.equal(unauthorizedCreditOrder.body.code, 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED');
  crmRepo.update((db: any) => { db.proformas.find((p: any) => p.id === 'proforma-approved-unpaid').validUntilJalali = '1300/01/01'; });
  const expiredOrder = await api('/api/crm/orders/from-proforma/proforma-approved-unpaid', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentMethod: 'cash' }),
  });
  assert.equal(expiredOrder.response.status, 400);
  assert.equal(expiredOrder.body.code, 'PROFORMA_EXPIRED');
  crmRepo.update((db: any) => { db.proformas.find((p: any) => p.id === 'proforma-approved-unpaid').validUntilJalali = '1405/10/30'; });
  const unpaidOrder = await api('/api/crm/orders/from-proforma/proforma-approved-unpaid', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentMethod: 'cash' }),
  });
  assert.equal(unpaidOrder.response.status, 409);
  assert.equal(unpaidOrder.body.code, 'SEPIDAR_V1_STOCK_DATABASE_REQUIRED');
  assert.equal(crmRepo.read().orders.some(o=>o.proformaId==='proforma-approved-unpaid'),false);
  // Financial receipt coverage operates on a pre-existing order, not an order
  // created by bypassing stock validation in the preview runtime.
  const existingUnpaidOrderId='fixture-existing-unpaid-order';
  crmRepo.update((db: any) => {
    db.orders.unshift({id:existingUnpaidOrderId,orderNumber:'ORD-EXISTING-UNPAID',
      proformaId:'proforma-approved-unpaid',contactId:'contact-owned',assignedUserId:salesUserId,
      customerName:'Owned customer',status:'confirmed',financialStatus:'unpaid',
      currency:'TOMAN',payableAmount:200,items:[],history:[],shippingStatus:'not_shipped',supplyStatus:'pending_check',
      paymentMethod:'cash',paymentLegs:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  });
  const prematureInvoice = await api(`/api/crm/orders/${existingUnpaidOrderId}/issue-final-invoice`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
  assert.equal(prematureInvoice.response.status, 400);
  assert.equal(prematureInvoice.body.code, 'PAYMENT_OR_CREDIT_REQUIRED');

  // Explicitly linked partial receipts must accumulate in the quote currency.
  for (const [amount, currency, expected] of [[50, 'TOMAN', 'partially_paid'], [1499, 'IRR', 'partially_paid'], [1, 'IRR', 'paid']] as const) {
    const receipt = await api('/api/crm/finance/payments', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: existingUnpaidOrderId, amount, currency, method: 'cash' }),
    });
    assert.equal(receipt.response.status, 201);
    assert.equal(receipt.body.data.contactId, 'contact-owned');
    const verification = await api(`/api/crm/finance/payments/${receipt.body.data.id}/verify`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(verification.response.status, 200);
    assert.equal(crmRepo.read().orders.find(o => o.id === existingUnpaidOrderId)?.financialStatus, expected);
    assert.equal(crmRepo.read().proformas.find(p => p.id === 'proforma-approved-unpaid')?.status,
      expected === 'paid' ? 'payment_completed' : 'customer_approved');
  }
  crmRepo.update((db: any) => {
    const actor = db.users.find((user: any) => user.id === salesUserId);
    actor.permissionOverrides.shipping = ['view', 'edit', 'create'];
    actor.permissionOverrides.supply = ['view', 'edit', 'create'];
    db.orders.unshift({ id: 'order-owned-not-ready', orderNumber: 'ORD-NOT-READY', assignedUserId: salesUserId, contactId: 'contact-owned', customerName: 'Owned customer', items: [], financialStatus: 'paid', status: 'confirmed', shippingStatus: 'not_shipped', supplyStatus: 'pending_check' });
    db.orders.unshift({ id: 'order-owned-pickup', orderNumber: 'ORD-PICKUP', assignedUserId: salesUserId, contactId: 'contact-owned', customerName: 'Owned customer', payableAmount: 25, currency: 'TOMAN', items: [{ id: 'line-owned-pickup', sku: 'SKU-PICKUP', title: 'Pickup item', quantity: 1, shippedQuantity: 0, supplyStatus: 'ready' }], financialStatus: 'paid', status: 'in_progress', shippingStatus: 'ready_to_ship', supplyStatus: 'ready' });
    db.payments.unshift({ id: 'pay-owned-pickup', code: 'PAY-OWNED-PICKUP', orderId: 'order-owned-pickup', contactId: 'contact-owned', customerName: 'Owned customer', amount: 25, currency: 'TOMAN', method: 'cash', verificationStatus: 'approved', legs: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as any);
    db.shipments.unshift({ id: 'shipment-owned-pickup', code: 'SHP-PICKUP', orderId: 'order-owned-pickup', orderNumber: 'ORD-PICKUP', contactId: 'contact-owned', customerName: 'Owned customer', method: 'in_person_pickup', status: 'ready', items: [{ orderItemId: 'line-owned-pickup', sku: 'SKU-PICKUP', title: 'Pickup item', quantity: 1 }], createdBy: 'test', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  });
  const customerPortalJourney = await api('/api/v1/portal/customer/contact-owned', { headers: { 'x-crm-playground': 'internal-preview' } });
  assert.equal(customerPortalJourney.response.status, 200);
  const pickupOrder=customerPortalJourney.body.orders.find((order:any)=>order.id==='order-owned-pickup');
  const pickupShipment=customerPortalJourney.body.shipments.find((shipment:any)=>shipment.id==='shipment-owned-pickup');
  assert.ok(pickupOrder);
  assert.ok(pickupShipment);
  assert.match(pickupOrder.nextAction, /آماده تحویل حضوری/);
  const sepidarDocumentsWithoutDatabase = await api('/api/v1/portal/customer/crm%3Acustomer-owned/sepidar-sales-documents', {
    headers: { 'x-crm-playground': 'internal-preview' },
  });
  assert.equal(sepidarDocumentsWithoutDatabase.response.status, 503);
  assert.equal(sepidarDocumentsWithoutDatabase.body.code, 'CUSTOMER_SEPIDAR_DOCUMENTS_UNAVAILABLE');
  crmRepo.update((db: any) => {
    const original = db.contacts.find((contact: any) => contact.id === 'contact-owned');
    original.mobile = '09120000000';
    db.contacts.push({ ...original, id: 'contact-owned-duplicate', customerCode: 'DUP-PORTAL' });
  });
  const ambiguousCustomerPortal = await api('/api/v1/portal/customer/09120000000', { headers: { 'x-crm-playground': 'internal-preview' } });
  assert.equal(ambiguousCustomerPortal.response.status, 409);
  assert.equal(ambiguousCustomerPortal.body.code, 'CUSTOMER_IDENTITY_AMBIGUOUS');
  crmRepo.update((db: any) => { db.contacts = db.contacts.filter((contact: any) => contact.id !== 'contact-owned-duplicate'); });
  const pickupBeforeReady = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-owned-not-ready', method: 'in_person_pickup' }),
  });
  assert.equal(pickupBeforeReady.response.status, 409);
  assert.equal(pickupBeforeReady.body.code, 'PICKUP_NOT_READY');
  const externalShipmentWithoutTracking = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-owned-pickup', method: 'freight' }),
  });
  assert.equal(externalShipmentWithoutTracking.response.status, 400);
  assert.equal(externalShipmentWithoutTracking.body.code, 'SHIPMENT_TRACKING_REQUIRED');
  const invalidPickupTransition = await api('/api/crm/shipments/shipment-owned-pickup', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'in_transit' }),
  });
  assert.equal(invalidPickupTransition.response.status, 409);
  assert.equal(invalidPickupTransition.body.code, 'INVALID_SHIPMENT_TRANSITION');
  // Handover is an exit from the warehouse: the final control must pass first.
  const pickupExitWithoutCheck = await api('/api/crm/shipments/shipment-owned-pickup', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'delivered' }),
  });
  assert.equal(pickupExitWithoutCheck.response.status, 409);
  assert.equal(pickupExitWithoutCheck.body.code, 'EXIT_CHECK_REQUIRED');
  // Warehouse exit checks are stored only in PostgreSQL. Without it the endpoint fails closed,
  // and a departure stays refused. The full passed-check path runs in the PostgreSQL integration suite.
  const pickupExitCheck = await api('/api/crm/warehouse/exit-checks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ check_code: 'EXIT-PICKUP-1', order_id: 'order-owned-pickup', shipment_id: 'shipment-owned-pickup', items_passed: 1, items_failed: 0 }),
  });
  assert.equal(pickupExitCheck.response.status, 503);
  assert.equal(pickupExitCheck.body.code, 'INVENTORY_DATABASE_REQUIRED');
  const pickupNoDb = await api('/api/crm/shipments/shipment-owned-pickup', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'delivered', receiptNote: 'تحویل ثبت‌شده' }),
  });
  assert.equal(pickupNoDb.response.status, 409);
  assert.equal(pickupNoDb.body.code, 'EXIT_CHECK_REQUIRED');

  crmRepo.update((db: any) => {
    let catalog = db.priceListItems.find((item: any) => item.sku === 'SHIP-REAL-1');
    if (!catalog) {
      catalog = { id: 'catalog-shipment-fixture', code: 'SHIP-REAL-1', sku: 'SHIP-REAL-1', title: 'قلم آزمایشی مرسوله', stockQuantity: 12, prices: {}, updatedAt: new Date().toISOString() };
      db.priceListItems.push(catalog);
    }
    catalog.sku = 'SHIP-REAL-1';
    catalog.title = 'قلم آزمایشی مرسوله';
    catalog.stockQuantity = 12;
    db.orders.unshift({
      id: 'order-real-items', orderNumber: 'ORD-REAL-ITEMS', assignedUserId: salesUserId,
      contactId: 'contact-owned', customerName: 'Owned customer', financialStatus: 'paid',
      payableAmount: 300, currency: 'TOMAN',
      status: 'in_progress', shippingStatus: 'not_shipped', supplyStatus: 'ready', history: [],
      finalInvoiceId: undefined,
      items: [{ id: 'line-real-1', sku: 'SHIP-REAL-1', title: 'قلم آزمایشی مرسوله', quantity: 3, shippedQuantity: 0, suppliedQuantity: 0, returnedQuantity: 0, supplyStatus: 'ready_for_delivery' }],
    });
    db.payments.unshift({ id: 'pay-real-items', code: 'PAY-REAL-ITEMS', orderId: 'order-real-items', contactId: 'contact-owned', customerName: 'Owned customer', amount: 300, currency: 'TOMAN', method: 'cash', verificationStatus: 'approved', legs: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as any);
    db.orders.unshift({
      id: 'order-unpaid-shipment', orderNumber: 'ORD-UNPAID', assignedUserId: salesUserId,
      contactId: 'contact-owned', customerName: 'Owned customer', financialStatus: 'unpaid',
      status: 'confirmed', shippingStatus: 'not_shipped', supplyStatus: 'ready', items: [],
    });
    db.shipments.unshift({ id: 'shipment-unpaid-existing', code: 'SHP-UNPAID', orderId: 'order-unpaid-shipment', orderNumber: 'ORD-UNPAID', customerName: 'Owned customer', method: 'freight', status: 'in_transit', items: [], createdBy: 'test', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  });
  const unrelatedSupplyRequest = await api('/api/crm/supply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-real-items', sku: 'NOT-ORDERED', title: 'قلم نامرتبط', requestedQty: 1 }),
  });
  assert.equal(unrelatedSupplyRequest.response.status, 400);
  assert.equal(unrelatedSupplyRequest.body.code, 'SUPPLY_ITEM_INVALID');
  const realSupplyRequest = await api('/api/crm/supply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-real-items', sku: 'SHIP-REAL-1', title: 'قلم آزمایشی مرسوله', requestedQty: 2 }),
  });
  assert.equal(realSupplyRequest.response.status, 201);
  const prematureSupplyReady = await api(`/api/crm/supply/${realSupplyRequest.body.data.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'ready_for_delivery' }),
  });
  assert.equal(prematureSupplyReady.response.status, 409);
  const availableSupply = await api(`/api/crm/supply/${realSupplyRequest.body.data.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'available', availableQty: 2 }),
  });
  assert.equal(availableSupply.response.status, 409, JSON.stringify(availableSupply.body));
  assert.equal(availableSupply.body.code, 'SEPIDAR_V1_STOCK_DATABASE_REQUIRED');
  assert.equal(crmRepo.read().supplyRequests.find(s=>s.id===realSupplyRequest.body.data.id)?.status,'needs_check');
  // Test the reservation transition separately for a previously checked supply
  // fixture. The PostgreSQL V1 suite exercises both real successful transitions.
  crmRepo.update((db:any)=>{
    const supply=db.supplyRequests.find((s:any)=>s.id===realSupplyRequest.body.data.id);
    supply.status='available';supply.availableQty=2;
  });
  const reservedSupply = await api(`/api/crm/supply/${realSupplyRequest.body.data.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'ready_for_delivery', reservedQty: 2 }),
  });
  assert.equal(reservedSupply.response.status, 409, JSON.stringify(reservedSupply.body));
  assert.equal(reservedSupply.body.code, 'SEPIDAR_V1_STOCK_DATABASE_REQUIRED');
  assert.equal(crmRepo.read().supplyRequests.find(s=>s.id===realSupplyRequest.body.data.id)?.status,'available');
  // Continue the independent shipment tests with an existing, previously
  // reserved order in the isolated JSON fixture; do not bypass the API gate.
  crmRepo.update((db:any)=>{
    const supply=db.supplyRequests.find((s:any)=>s.id===realSupplyRequest.body.data.id);
    supply.status='ready_for_delivery';supply.reservedQty=2;supply.stockSource='warehouse_checked';
    const line=db.orders.find((o:any)=>o.id==='order-real-items').items[0];
    line.supplyStatus='ready_for_delivery';line.suppliedQuantity=2;
  });

  const unpaidShipment = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-unpaid-shipment', method: 'freight', carrierName: 'Test carrier', trackingCode: 'TEST-0' }),
  });
  assert.equal(unpaidShipment.response.status, 409);
  assert.equal(unpaidShipment.body.code, 'FULFILLMENT_FINANCE_REQUIRED');
  const unpaidDelivery = await api('/api/crm/shipments/shipment-unpaid-existing', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'delivered' }),
  });
  assert.equal(unpaidDelivery.response.status, 409);
  assert.equal(unpaidDelivery.body.code, 'FULFILLMENT_FINANCE_REQUIRED');
  const wrongShipmentItem = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-real-items', method: 'freight', carrierName: 'Test carrier', trackingCode: 'TEST-1', items: [{ orderItemId: 'foreign-line', sku: 'WRONG', quantity: 1 }] }),
  });
  assert.equal(wrongShipmentItem.response.status, 400);
  assert.equal(wrongShipmentItem.body.code, 'INVALID_SHIPMENT_ITEM');
  const overShipmentItem = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-real-items', method: 'freight', carrierName: 'Test carrier', trackingCode: 'TEST-2', items: [{ orderItemId: 'line-real-1', sku: 'SHIP-REAL-1', quantity: 4 }] }),
  });
  assert.equal(overShipmentItem.response.status, 409);
  assert.equal(overShipmentItem.body.code, 'SHIPMENT_QUANTITY_EXCEEDED');
  const firstPartialShipment = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-real-items', method: 'freight', carrierName: 'Test carrier', trackingCode: 'TEST-3', items: [{ orderItemId: 'line-real-1', sku: 'SHIP-REAL-1', quantity: 1 }] }),
  });
  assert.equal(firstPartialShipment.response.status, 201);
  assert.equal(firstPartialShipment.body.data.isPartial, true);
  assert.equal(firstPartialShipment.body.data.status, 'ready');
  assert.equal(crmRepo.read().orders.find((order:any)=>order.id==='order-real-items').shippingStatus,'ready_to_ship');
  assert.equal(crmRepo.read().orders.find((order: any) => order.id === 'order-real-items').items[0].shippedQuantity, 0);
  assert.equal(crmRepo.read().priceListItems.find((item: any) => item.sku === 'SHIP-REAL-1').stockQuantity, 12);
  const duplicateReservedQuantity = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-real-items', method: 'freight', carrierName: 'Test carrier', trackingCode: 'TEST-4', items: [{ orderItemId: 'line-real-1', sku: 'SHIP-REAL-1', quantity: 3 }] }),
  });
  assert.equal(duplicateReservedQuantity.response.status, 409);
  const departureWithoutExit = await api(`/api/crm/shipments/${firstPartialShipment.body.data.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'in_transit' }),
  });
  assert.equal(departureWithoutExit.response.status, 409);
  assert.equal(departureWithoutExit.body.code, 'EXIT_CHECK_REQUIRED');
  assert.equal(crmRepo.read().shipments.find((entry:any)=>entry.id===firstPartialShipment.body.data.id).status,'ready');
  // Isolated JSON test has no PostgreSQL exit-check store. Seed an already departed
  // shipment solely to retain independent coverage of delivery accounting and idempotence.
  crmRepo.update((db:any)=>{
    db.shipments.find((entry:any)=>entry.id===firstPartialShipment.body.data.id).status='in_transit';
    db.orders.find((order:any)=>order.id==='order-real-items').shippingStatus='partially_shipped';
  });
  const firstDelivery = await api(`/api/crm/shipments/${firstPartialShipment.body.data.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'delivered' }),
  });
  assert.equal(firstDelivery.response.status, 200);
  assert.equal(crmRepo.read().orders.find((order: any) => order.id === 'order-real-items').items[0].shippedQuantity, 1);
  assert.equal(crmRepo.read().priceListItems.find((item: any) => item.sku === 'SHIP-REAL-1').stockQuantity, 11);
  const repeatedDelivery = await api(`/api/crm/shipments/${firstPartialShipment.body.data.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'delivered' }),
  });
  assert.equal(repeatedDelivery.response.status, 200);
  assert.equal(crmRepo.read().orders.find((order: any) => order.id === 'order-real-items').items[0].shippedQuantity, 1);
  assert.equal(crmRepo.read().priceListItems.find((item: any) => item.sku === 'SHIP-REAL-1').stockQuantity, 11);
  const finalPartialShipment = await api('/api/crm/shipments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'order-real-items', method: 'freight', carrierName: 'Test carrier', trackingCode: 'TEST-5', items: [{ orderItemId: 'line-real-1', sku: 'SHIP-REAL-1', quantity: 2 }] }),
  });
  assert.equal(finalPartialShipment.response.status, 201);
  assert.equal(finalPartialShipment.body.data.isPartial, false);

  crmRepo.update((db: any) => {
    db.accountingConfig.providerName = 'سپیدار';
    const actor = db.users.find((user: any) => user.id === salesUserId);
    actor.permissionOverrides.integrations = ['view', 'edit'];
    db.deals.unshift({ id: 'deal-sepidar-readonly-test', assignedUserId: salesUserId, ownerUserId: salesUserId, title: 'test-only' });
  });
  const sepidarPush = await api('/api/integrations/accounting/push-deal/deal-sepidar-readonly-test', { method: 'POST' });
  assert.equal(sepidarPush.response.status, 405);
  assert.equal(sepidarPush.body.code, 'SEPIDAR_READ_ONLY');
  crmRepo.update((db: any) => { db.accountingConfig.providerName = 'نام دلخواه مدیر'; });
  const renamedProviderPush = await api('/api/integrations/accounting/push-deal/deal-sepidar-readonly-test', { method: 'POST' });
  assert.equal(renamedProviderPush.response.status, 405);
  assert.equal(renamedProviderPush.body.code, 'ACCOUNTING_WRITE_DISABLED');
  crmRepo.update((db: any) => { db.accountingConfig.providerName = 'سپیدار'; });
  const simulatedSepidarSync = await api('/api/integrations/accounting/sync-prices', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ simulatePercentChange: 5 }),
  });
  assert.equal(simulatedSepidarSync.response.status, 403);
  assert.equal(simulatedSepidarSync.body.code, 'SEPIDAR_READ_ONLY');
});
