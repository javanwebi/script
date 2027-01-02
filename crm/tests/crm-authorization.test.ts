import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CRM_ENDPOINT_POLICIES,
  authorizeCrmEndpoint,
  canAccessCrmRecord,
  enforceCrmDataScope,
  filterCrmRecordsByScope,
  isSmsWebhookSecretValid,
  resolveCrmEndpointPolicy,
  resolveCrmNonStaffEndpoint,
  scopeCrmResponse,
} from '../server/authorization.ts';
import { canEditFinanceSettings, type EffectiveStaffContext } from '../server/auth.ts';
import { dispatchRealSmsViaGateway } from '../server/smsGateway.ts';
import { readDossierForzaSummary } from '../server/dossierForzaSummary.ts';

const db = (extra: Record<string, unknown> = {}) => ({
  users: [
    { id: 'u-sales-a', fullName: 'Sales A', departmentId: 'sales' },
    { id: 'u-sales-b', fullName: 'Sales B', departmentId: 'sales' },
    { id: 'u-finance', fullName: 'Finance', departmentId: 'finance' },
  ],
  contacts: [
    { id: 'c-a', name: 'Customer A', owner: 'Sales A' },
    { id: 'c-b', name: 'Customer B', owner: 'Sales B' },
  ],
  deals: [], inquiries: [], proformas: [], orders: [{ id: 'o-a', owner: 'Sales A' }, { id: 'o-b', owner: 'Sales B' }], payments: [], cheques: [],
  supplyRequests: [{ id: 's-a', orderId: 'o-a' }, { id: 's-b', orderId: 'o-b' }],
  shipments: [{ id: 'sh-a', orderId: 'o-a' }, { id: 'sh-b', orderId: 'o-b' }],
  returns: [{ id: 'r-a', orderId: 'o-a' }, { id: 'r-b', orderId: 'o-b' }],
  supportTickets: [{ id: 't-a', contactId: 'c-a' }, { id: 't-b', contactId: 'c-b' }],
  customerAddresses: [{ id: 'ad-a', contactId: 'c-a' }, { id: 'ad-b', contactId: 'c-b' }],
  customerRelatedPersons: [{ id: 'rp-a', contactId: 'c-a' }, { id: 'rp-b', contactId: 'c-b' }],
  smsMessages: [{ id: 'sms-a', contactId: 'c-a' }, { id: 'sms-b', contactId: 'c-b' }],
  smsReceived: [{ id: 'in-a', contactId: 'c-a' }, { id: 'in-b', contactId: 'c-b' }],
  attachments: [{ id: 'at-a', entityType: 'contact', entityId: 'c-a' }, { id: 'at-b', entityType: 'contact', entityId: 'c-b' }],
  dossierNotes: [], activities: [], dailyTasks: [], cards: [], customerEvents: [], proformaVersions: [],
  approvalRequests: [],
  ...extra,
}) as any;

const staff = (
  id: string,
  fullName: string,
  permissions: Record<string, string[]> = {},
  dataScope: 'own' | 'department' | 'all' = 'own',
  superAdmin = false,
): EffectiveStaffContext => ({
  user: { id, fullName, departmentId: id === 'u-sales-a' ? 'sales' : 'finance' } as any,
  sessionId: 'test-session', roleCodes: [], roleNames: [], isSuperAdmin: superAdmin,
  permissions: permissions as any, dataScope,
  commercialLimits: {
    maxDiscountPercent: 0, minPricePercentOfBase: 100, maxDealAmount: 0,
    canApproveCredit: superAdmin, canApprovePayment: superAdmin, canIssueFinalInvoice: superAdmin,
    canViewFinancials: superAdmin, canViewCostAndProfit: superAdmin,
  },
});

const salesA = staff('u-sales-a', 'Sales A', {
  contacts: ['view', 'edit'], orders: ['view'], sms: ['view'], supply: ['view'], shipping: ['view'], returns: ['view'],
});

test('bank and payment settings require finance edit permission', () => {
  assert.equal(canEditFinanceSettings(staff('u-sales-a', 'Sales A', { settings: ['view', 'edit'] })), false);
  assert.equal(canEditFinanceSettings(staff('u-finance', 'Finance', { finance: ['view'] })), false);
  assert.equal(canEditFinanceSettings(staff('u-finance', 'Finance', { finance: ['edit'] })), true);
  assert.equal(canEditFinanceSettings(staff('u-sales-a', 'Admin', {}, 'all', true)), true);
});

test('physical shipment dispatch requires the shipment edit grant and shipment record scope',()=>{
  const policy=resolveCrmEndpointPolicy('POST','/api/crm/warehouse/shipments/sh-a/dispatch');
  assert.ok(policy);
  assert.deepEqual(policy.grants,[{module:'shipping',action:'edit'}]);
  assert.equal(policy.record,'shipment');
});

test('proof-backed shipment delivery requires the shipment edit grant and shipment record scope',()=>{
  const policy=resolveCrmEndpointPolicy('POST','/api/crm/warehouse/shipments/sh-a/deliveries');
  assert.ok(policy);
  assert.deepEqual(policy.grants,[{module:'shipping',action:'edit'}]);
  assert.equal(policy.record,'shipment');
});

test('endpoint policy inventory has no duplicate method/path entries', () => {
  const keys = CRM_ENDPOINT_POLICIES.map((entry) => `${entry.method} ${entry.path}`);
  assert.equal(new Set(keys).size, keys.length, 'duplicate policies can shadow later authorization rules');
});

test('all active staff CRM route registrations are covered by the explicit endpoint policy inventory', () => {
  const files = [
    new URL('../server.ts', import.meta.url),
    new URL('../server/auth.ts', import.meta.url),
    new URL('../server/adoptedAuth.ts', import.meta.url),
    new URL('../server/routes/operationsRoutes.ts', import.meta.url),
    new URL('../server/routes/financeSupplyRoutes.ts', import.meta.url),
    new URL('../server/routes/inventoryReservationRoutes.ts', import.meta.url),
    new URL('../server/routes/crmModulesRoutes.ts', import.meta.url),
    new URL('../server/routes/dossierRoutes.ts', import.meta.url),
    new URL('../server/routes/sepidarCustomerImportRoutes.ts', import.meta.url),
    new URL('../server/routes/sepidarProformaQueueRoutes.ts', import.meta.url),
  ];
  const registration = /(?:app|router)\.(get|post|put|patch|delete)\(\s*(['"])(\/[^'"]+)\2/gi;
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(registration)) {
      const path = match[3];
      const classified = resolveCrmEndpointPolicy(match[1], path) || resolveCrmNonStaffEndpoint(match[1], path);
      assert.ok(classified, `Missing policy/guard for ${match[1].toUpperCase()} ${path} in ${file.pathname}`);
    }
  }
});

test('release health is explicitly public for GET only and does not widen internal API access', () => {
  assert.equal(resolveCrmNonStaffEndpoint('GET','/healthz')?.guard,'public-health');
  assert.equal(resolveCrmNonStaffEndpoint('POST','/healthz'),null);
  assert.equal(resolveCrmNonStaffEndpoint('GET','/healthz/anything'),null);
});

test('SMS inbound webhook requires a configured secret and compares it safely', () => {
  assert.equal(isSmsWebhookSecretValid('gateway-secret', 'gateway-secret'), true);
  assert.equal(isSmsWebhookSecretValid('gateway-secret', 'wrong-secret'), false);
  assert.equal(isSmsWebhookSecretValid('gateway-secret', ''), false);
  assert.equal(isSmsWebhookSecretValid('', 'gateway-secret'), false);
  assert.equal(resolveCrmNonStaffEndpoint('POST', '/api/webhooks/sms/inbound')?.guard, 'sms-webhook-secret-or-staff-permission');
  assert.equal(resolveCrmNonStaffEndpoint('GET', '/api/v1/portal/customer/crm%3Acustomer-a/sepidar-sales-documents')?.guard, 'website-api-key');
});

test('unknown internal routes fail closed', () => {
  for (const [method, path] of [
    ['GET', '/api/crm/bootstrap'], ['PATCH', '/api/crm/contacts/c-a'],
    ['POST', '/api/crm/finance/payments'], ['PUT', '/api/integrations/accounting/config'],
    ['POST', '/api/crm/staff/users'], ['GET', '/api/crm/attachments'],
    ['POST', '/api/crm/sms/send'], ['PATCH', '/api/crm/returns/r-a'],
  ]) assert.ok(resolveCrmEndpointPolicy(method, path), `${method} ${path} must have policy`);
  assert.equal(resolveCrmEndpointPolicy('POST', '/api/crm/not-yet-classified'), null);
  assert.equal(authorizeCrmEndpoint('POST', '/api/crm/not-yet-classified', salesA, undefined, db()).reason, 'unclassified');
});

test('direct API authorization denies staff without module permission and retains admin access', () => {
  const state = db();
  assert.equal(authorizeCrmEndpoint('POST', '/api/crm/contacts', staff('u-1', 'No Access'), undefined, state).allowed, false);
  const admin = staff('u-admin', 'Admin', {}, 'all', true);
  assert.equal(authorizeCrmEndpoint('POST', '/api/crm/contacts', admin, undefined, state).allowed, true);
  const financeReadOnly = staff('u-finance', 'Finance', { finance: ['approve'] });
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/finance/overview', financeReadOnly, undefined, state).allowed, false);
  const financeEnabled = staff('u-finance', 'Finance', { finance: ['view', 'view_financials'] });
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/finance/overview', financeEnabled, undefined, state).allowed, true);
  assert.equal(authorizeCrmEndpoint('PUT', '/api/integrations/accounting/config', financeReadOnly, undefined, state).allowed, false);
  const settingsReader = staff('u-settings-read', 'Settings Reader', { settings: ['view'] });
  const settingsEditor = staff('u-settings-edit', 'Settings Editor', { settings: ['view', 'edit'] });
  assert.equal(authorizeCrmEndpoint('PUT', '/api/crm/settings/lists', settingsReader, undefined, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('PUT', '/api/crm/settings/lists', settingsEditor, undefined, state).allowed, true);
});

test('inventory reservation endpoints are restricted to warehouse supply permissions', () => {
  const state = db();
  const warehouseReader = staff('u-warehouse', 'Warehouse', { supply: ['view'] });
  const warehouseOperator = staff('u-warehouse', 'Warehouse', { supply: ['view', 'create', 'edit'] });
  const financeOnly = staff('u-finance', 'Finance', { finance: ['view', 'approve'] });
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/inventory/reservations', warehouseReader, undefined, state).allowed, true);
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/inventory/reservable-orders', warehouseReader, undefined, state).allowed, true);
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/inventory/reservable-orders', financeOnly, undefined, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/inventory/reservations', financeOnly, undefined, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('POST', '/api/crm/inventory/reservations', warehouseReader, undefined, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('POST', '/api/crm/inventory/reservations', warehouseOperator, undefined, state).allowed, true);
  assert.equal(authorizeCrmEndpoint('PATCH', '/api/crm/inventory/reservations/rsv-1', warehouseReader, { params: { id: 'rsv-1' } } as any, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('PATCH', '/api/crm/inventory/reservations/rsv-1', warehouseOperator, { params: { id: 'rsv-1' } } as any, state).allowed, true);
});

test('fulfillment and exit-check routes separate shipping view, create and edit permissions',()=>{
  const state=db();
  const shippingReader=staff('shipping-reader','Shipping Reader',{shipping:['view']});
  const shippingCreator=staff('shipping-creator','Shipping Creator',{shipping:['view','create']});
  const shippingEditor=staff('shipping-editor','Shipping Editor',{shipping:['view','edit']});
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/fulfillment/tasks',shippingReader,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('POST','/api/crm/fulfillment/tasks',shippingReader,undefined,state).allowed,false);
  assert.equal(authorizeCrmEndpoint('POST','/api/crm/fulfillment/tasks',shippingCreator,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('PATCH','/api/crm/fulfillment/tasks/task-1',shippingEditor,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/fulfillment/tasks/task-1/items',shippingReader,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('PATCH','/api/crm/fulfillment/tasks/task-1/items/item-1',shippingReader,undefined,state).allowed,false);
  assert.equal(authorizeCrmEndpoint('PATCH','/api/crm/fulfillment/tasks/task-1/items/item-1',shippingEditor,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/warehouse/exit-checks',shippingReader,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('POST','/api/crm/warehouse/exit-checks',shippingCreator,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('PATCH','/api/crm/warehouse/exit-checks/check-1',shippingEditor,undefined,state).allowed,true);
});

test('Sepidar operational reads independently require price or supply view permission',()=>{
  const state=db();
  const priceStaff=staff('price-user','Price',{price_lists:['view']});
  const supplyStaff=staff('supply-user','Supply',{supply:['view']});
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/sepidar/prices',priceStaff,undefined,state).allowed,true);
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/sepidar/stock',priceStaff,undefined,state).allowed,false);
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/sepidar/prices',supplyStaff,undefined,state).allowed,false);
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/sepidar/stock',supplyStaff,undefined,state).allowed,true);
});

test('Sepidar customer financial data requires contact scope and finance permission',()=>{
  const state=db();
  const finance=staff('u-sales-a','Finance',{contacts:['view'],finance:['view']});
  const read=(id:string)=>authorizeCrmEndpoint('GET','/api/crm/contacts/'+id+'/sepidar',finance,{params:{id}} as any,state);
  assert.equal(read('c-a').allowed,true);
  assert.equal(read('c-b').allowed,false);
  const integration=staff('u-sales-a','Integration',{contacts:['view'],integrations:['edit']});
  assert.equal(authorizeCrmEndpoint('POST','/api/crm/contacts/c-a/sepidar/link',integration,{params:{id:'c-a'}} as any,state).allowed,false);
  assert.equal(authorizeCrmEndpoint('GET','/api/crm/contacts/c-a/sepidar',salesA,{params:{id:'c-a'}} as any,state).allowed,false);
});

test('Sepidyar source profiles require assigned customer access and contacts view permission',()=>{
  const state=db();
  const read=(id:string,actor:EffectiveStaffContext)=>authorizeCrmEndpoint('GET','/api/crm/contacts/'+id+'/sepidyar-profile',actor,{params:{id}} as any,state);
  assert.equal(read('c-a',salesA).allowed,true);
  assert.equal(read('c-b',salesA).allowed,false);
  assert.equal(read('c-a',staff('u-sales-a','Sales A',{})).allowed,false);
});

test('salesperson reads, mutations, and referenced child writes stay within assigned customer records', () => {
  const state = db();
  assert.deepEqual(filterCrmRecordsByScope(state.contacts, salesA, state).map((row: any) => row.id), ['c-a']);
  assert.equal(canAccessCrmRecord(state.contacts[1], salesA, state), false);
  assert.equal(authorizeCrmEndpoint('PATCH', '/api/crm/contacts/c-b', salesA, { params: { id: 'c-b' } } as any, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('POST', '/api/crm/contacts/c-b/addresses', salesA, { params: { id: 'c-b' }, body: {} } as any, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/attachments/at-b/download', salesA, { params: { id: 'at-b' } } as any, state).allowed, false);
  assert.equal(authorizeCrmEndpoint('GET', '/api/crm/attachments/at-a/download', salesA, { params: { id: 'at-a' } } as any, state).allowed, true);
  assert.deepEqual(scopeCrmResponse('/api/crm/supply', { data: state.supplyRequests }, salesA, state).data.map((row: any) => row.id), ['s-a']);
  assert.deepEqual(scopeCrmResponse('/api/crm/shipments', { data: state.shipments }, salesA, state).data.map((row: any) => row.id), ['sh-a']);
  assert.deepEqual(scopeCrmResponse('/api/crm/returns', { data: state.returns }, salesA, state).data.map((row: any) => row.id), ['r-a']);
  assert.deepEqual(enforceCrmDataScope({ body: { contactId: 'c-b' }, query: {}, params: {} } as any, salesA, state), { allowed: false, reason: 'reference-scope' });
  assert.equal(enforceCrmDataScope({ body: { contactId: 'c-a' }, query: {}, params: {} } as any, salesA, state).allowed, true);
  assert.equal(enforceCrmDataScope({ body: { primaryId: 'c-a', duplicateId: 'c-b' }, query: {}, params: {} } as any, salesA, state).allowed, false);
  assert.equal(enforceCrmDataScope({ body: { contacts: [{ owner: 'Sales B' }] }, query: {}, params: {} } as any, salesA, state).allowed, false);
});

test('bootstrap response removes other salesperson customer and child data (including attachments and SMS)', () => {
  const state = db({
    orders: [{ id: 'o-a', owner: 'Sales A' }, { id: 'o-b', owner: 'Sales B' }],
    finalInvoices: [{ id: 'i-a', orderId: 'o-a' }, { id: 'i-b', orderId: 'o-b' }],
    customerMergeLogs: [
      { id: 'm-aa', primaryContactId: 'c-a', mergedContactId: 'c-a' },
      { id: 'm-ab', primaryContactId: 'c-a', mergedContactId: 'c-b' },
    ],
  });
  const response = scopeCrmResponse('/api/crm/bootstrap', {
    contacts: state.contacts,
    customerAddresses: state.customerAddresses,
    customerRelatedPersons: state.customerRelatedPersons,
    supplyRequests: state.supplyRequests,
    shipments: state.shipments,
    returns: state.returns,
    supportTickets: state.supportTickets,
    smsMessages: state.smsMessages,
    smsReceived: state.smsReceived,
    attachments: state.attachments,
    customerMergeLogs: state.customerMergeLogs,
  }, salesA, state);
  const expected = {
    contacts: ['c-a'], customerAddresses: ['ad-a'], customerRelatedPersons: ['rp-a'],
    supplyRequests: ['s-a'], shipments: ['sh-a'], returns: ['r-a'], supportTickets: ['t-a'],
    smsMessages: ['sms-a'], smsReceived: ['in-a'], attachments: ['at-a'], customerMergeLogs: ['m-aa'],
  };
  for (const [key, ids] of Object.entries(expected)) assert.deepEqual(response[key].map((row: any) => row.id), ids, key);
  assert.deepEqual(response.priceLists, []);
  assert.deepEqual(response.finalInvoices, []);
  assert.equal(response.accountingConfig, undefined);
  assert.equal(response.websiteIntegration, undefined);
  const fullScopeWithoutContactRead = staff('u-sales-a', 'Sales A', {}, 'all');
  const deniedModuleBootstrap = scopeCrmResponse('/api/crm/bootstrap', { contacts: state.contacts }, fullScopeWithoutContactRead, state);
  assert.deepEqual(deniedModuleBootstrap.contacts, []);
});

test('settings bootstrap never exposes payment account configuration without finance visibility', () => {
  const state = db();
  const settingsOnly = staff('u-sales-a', 'Sales A', { settings: ['view'] }, 'all');
  const financeViewer = staff('u-finance', 'Finance', { settings: ['view'], finance: ['view'] }, 'all');
  const payload = { settingsLists: { lostReasons: [], paymentSettings: { bankAccounts: [{ id: 'bank-1', cardNumber: '****1808' }] } } };
  const hidden = scopeCrmResponse('/api/crm/bootstrap', payload, settingsOnly, state);
  assert.deepEqual(hidden.settingsLists, { lostReasons: [] });
  const visible = scopeCrmResponse('/api/crm/bootstrap', payload, financeViewer, state);
  assert.equal(visible.settingsLists.paymentSettings.bankAccounts[0].id, 'bank-1');
});

test('department scope includes colleagues but not another department; unlinked child data defaults hidden', () => {
  const state = db({ contacts: [
    ...db().contacts,
    { id: 'c-fin', name: 'Finance Customer', owner: 'Finance' },
  ],
  customerAddresses: [
    { id: 'ad-a', contactId: 'c-a' }, { id: 'ad-b', contactId: 'c-b' }, { id: 'ad-orphan', contactId: 'missing' },
  ] });
  const dept = staff('u-sales-a', 'Sales A', { contacts: ['view'] }, 'department');
  assert.deepEqual(filterCrmRecordsByScope(state.contacts, dept, state).map((row: any) => row.id), ['c-a', 'c-b']);
  assert.deepEqual(scopeCrmResponse('/api/crm/bootstrap', { customerAddresses: state.customerAddresses }, dept, state).customerAddresses.map((row: any) => row.id), ['ad-a', 'ad-b']);
});


test('canonical CRM auth path preserves the exact public and protected auth route inventory', () => {
  for (const [method,suffix] of [['GET','status'],['POST','login'],['POST','setup-admin'],['GET','me'],['POST','logout'],['POST','change-password'],['GET','sessions'],['DELETE','sessions/id']]) {
    assert.equal(resolveCrmNonStaffEndpoint(method, '/api/crm/auth/'+suffix)?.guard,resolveCrmNonStaffEndpoint(method, '/api/auth/'+suffix)?.guard);
  }
  assert.equal(resolveCrmNonStaffEndpoint('POST', '/api/crm/auth/unknown'),null);
});

test('indexed bulk scope matches individual checks and rejects missing or conflicting parents', () => {
  const state = db({
    contacts: Array.from({length: 3000}, (_, i) => ({id:`contact-${i}`,ownerUserId:i%2?'u-sales-b':'u-sales-a'})),
    orders: [{id:'allowed-order',ownerUserId:'u-sales-a'},{id:'denied-order',ownerUserId:'u-sales-b'}],
  });
  const records = [
    ...state.contacts.map((contact:any,i:number)=>({id:`row-${i}`,contactId:contact.id,orderId:'allowed-order'})),
    {id:'conflicting',contactId:'contact-0',orderId:'denied-order'},
    {id:'missing',contactId:'not-present',orderId:'allowed-order'},
    {id:'wrong-entity',entityType:'contact',entityId:'contact-1'},
  ];
  const expected=records.filter(record=>canAccessCrmRecord(record,salesA,state)).map(record=>record.id);
  assert.deepEqual(filterCrmRecordsByScope(records,salesA,state).map(record=>record.id),expected);
  assert.equal(expected.length,1500);
});

test('SMS remains internal-queued until a configured provider acknowledges with its own message id',async()=>{
 const payload={to:'09120000000',from:'30001234',message:'آزمون داخلی بدون ارسال واقعی'};
 let calls=0;
 const mock=async()=>{calls++;return Response.json({status:1,data:{messageIds:['mock-accepted-77']}});};
 const disconnected=await dispatchRealSmsViaGateway({provider:'smsir',isConnected:false,apiKey:'mock-key'} as any,payload,mock as any);
 assert.equal(disconnected.status,'queued');
 assert.equal(disconnected.ok,false);
 assert.equal(calls,0,'a connected flag is required even if credentials exist');
 const noCredential=await dispatchRealSmsViaGateway({provider:'custom_http',isConnected:true,customSendUrlTemplate:''} as any,payload,mock as any);
 assert.equal(noCredential.status,'queued');
 assert.equal(calls,0,'no provider request is made without provider credentials');
});

test('2xx or nominal provider success without a verifiable message id never becomes sent',async()=>{
 const payload={to:'09120000000',message:'آزمون قراردادی'};
 const cases=[
  [{provider:'kavenegar',isConnected:true,apiKey:'mock'} ,{return:{status:200},entries:[{}]}],
  [{provider:'smsir',isConnected:true,apiKey:'mock'},{status:1,data:{}}],
  [{provider:'smsir',isConnected:true,apiKey:'mock'},{status:1,data:{packId:'pack-accepted',messageIds:[0]}}],
  [{provider:'farazsms',isConnected:true,apiKey:'mock'},{data:{}}],
  [{provider:'melipayamak',isConnected:true,username:'mock',password:'mock'},{RetStatus:1}],
  [{provider:'custom_http',isConnected:true,customSendUrlTemplate:'https://mock.example/send'},{ok:true}],
 ] as const;
 for(const [cfg,body] of cases){
  let calls=0;
  const mock=async()=>{calls++;return Response.json(body);};
  const result=await dispatchRealSmsViaGateway(cfg as any,payload,mock as any);
  assert.equal(calls,1);
  assert.equal(result.ok,false);
  assert.equal(result.status,'failed');
  assert.equal(result.providerMessageId,undefined);
 }
});

test('a provider acceptance id is recorded as queued, never delivered or sent without a delivery receipt',async()=>{
 const payload={to:'09120000000',message:'آزمون پذیرش mock'};
 let calls=0;
 const mock=async()=>{calls++;return Response.json({return:{status:200},entries:[{messageid:987654,cost:1200}]});};
 const result=await dispatchRealSmsViaGateway({provider:'kavenegar',isConnected:true,apiKey:'mock-key'} as any,payload,mock as any);
 assert.equal(calls,1);
 assert.equal(result.ok,true);
 assert.equal(result.providerMessageId,'987654');
 assert.equal(result.status,'queued');
 assert.match(result.statusText,/تحویل.*تأیید نشده/);
});

test('FORZA dossier stays fail-closed without a durable explicit staff-sharing consent',async()=>{
 const client={query:async()=>({rows:[{user_id:'verified-portal-owner'}],rowCount:1})};
 const result=await readDossierForzaSummary(client as any,'contact-owner-a');
 assert.equal(result.status,'consent_required');
 assert.deepEqual(result.consultations,[]);
 assert.deepEqual(result.imageIdentifications,[]);
});
