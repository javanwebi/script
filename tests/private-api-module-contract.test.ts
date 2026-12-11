import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const api = read('../server/db/privateIntegrationApi.ts');
const resources = read('../server/db/privateIntegrationResourcesApi.ts');
const crmReadOnlyApi = read('../server/db/crmReadOnlyApi.ts');
const crmReadOnlyClient = read('../server/db/crmReadOnlyClient.ts');
const scopes = read('../src/services/apiIntegrationScopes.ts');
const manager = read('../src/admin/modules/ApiIntegrationManager.tsx');
const siteGate = read('../server/siteAccessGate.ts');
const server = read('../server.ts');

test('private resource routes are registered before the fail-closed /api/v1 handler', () => {
  const registration = api.indexOf('registerPrivateIntegrationResourcesApi(app');
  const fallback = api.indexOf("app.use('/api/v1'");
  assert.ok(registration >= 0, 'resource route registrar must be wired');
  assert.ok(fallback >= 0, 'private namespace must retain its fail-closed fallback');
  assert.ok(registration < fallback, 'resource routes must be registered before the 404 fallback');
});

test('the private API is registered once through the site access setup before the storefront gate', () => {
  assert.match(siteGate, /registerPrivateIntegrationApi\(app\)/);
  assert.ok(siteGate.indexOf('registerPrivateIntegrationApi(app)') < siteGate.indexOf("app.get('/api/site-access/status'"));
  assert.ok(server.indexOf('registerSiteAccessGateRoutes(app)') < server.indexOf('app.use(siteAccessGateMiddleware())'));
  assert.doesNotMatch(server, /registerPrivateIntegrationApi\(app\)/, 'do not register duplicate /api/v1 handlers in server.ts');
});

test('website portal reads Sepidar through CRM with customer-scoped price and document routes', () => {
  assert.match(siteGate, /registerCrmReadOnlyApi\(app\)/);
  assert.ok(siteGate.indexOf('registerCrmReadOnlyApi(app)') < siteGate.indexOf("app.get('/api/site-access/status'"));
  assert.match(crmReadOnlyApi, /getPortalIdentity\(req\)/);
  assert.match(crmReadOnlyApi, /getCustomerPrice\(String\(req.params.sku\),key\)/);
  assert.match(crmReadOnlyApi, /getPublishedCustomerProforma\(database\(\),customerId,documentId\)/);
  assert.doesNotMatch(crmReadOnlyApi, /crmReadOnlyClient\.(?:getProforma|listProformas)\(/);
  assert.match(crmReadOnlyApi, /getInvoice\(key,String\(req.params.id\)\)/);
  assert.match(crmReadOnlyClient, /CRM_SITE_API_BASE_URL/);
  assert.doesNotMatch(crmReadOnlyClient, /VITE_/);
});

test('master preset is available in the owner API manager and includes the defined scopes', () => {
  assert.match(scopes, /API_INTEGRATION_MASTER_SCOPES\s*=\s*\[\.\.\.API_INTEGRATION_SCOPES\]/);
  assert.match(manager, /API_INTEGRATION_MASTER_SCOPES/);
  assert.match(manager, /انتخاب دسترسی جامع/);
});

test('each operational business module has a scoped REST route', () => {
  for (const scope of [
    'catalog:read', 'catalog:write',
    'customers:read', 'customers:write',
    'inquiries:write', 'quotes:read',
    'orders:read', 'orders:write',
    'crm:read', 'crm:write',
    'support:read', 'support:write',
    'warehouse:read', 'warehouse:write',
    'forza:use', 'reports:read',
  ]) {
    assert.ok(api.includes("'" + scope + "'") || resources.includes("'" + scope + "'"), 'missing route scope: ' + scope);
  }
  for (const route of [
    '/api/v1/catalog/families',
    '/api/v1/catalog/skus',
    '/api/v1/customers',
    '/api/v1/inquiries/:id/status',
    '/api/v1/quotes',
    '/api/v1/orders',
    '/api/v1/orders/:id/status',
    '/api/v1/crm/customers/:key/followups',
    '/api/v1/crm/customers/:key/360',
    '/api/v1/support/tickets',
    '/api/v1/support/tickets/:id',
    '/api/v1/support/tickets/:id/reply',
    '/api/v1/warehouse/requests',
    '/api/v1/reports/summary',
    '/api/v1/forza/catalog-lookup',
  ]) assert.ok(resources.includes(route), 'missing REST route: ' + route);
});

test('catalog write is restricted to technical specs and does not expose customer prices or stock', () => {
  assert.match(resources, /update public\.catalog_variants set technical_specs=/);
  assert.match(resources, /function safeSku/);
  assert.doesNotMatch(resources, /set (price|stock|images|active)\s*=/i);
  assert.match(resources, /invalidatePublicCatalogCache\(\)/);
});

test('customer contact and order shipping data require customers:read', () => {
  assert.match(resources, /if \(includeContact\)\s*\{\s*result\.shippingAddress/);
  assert.match(resources, /identity\.scopes\.includes\('customers:read'\)/);
  assert.match(api, /identity\.scopes\.includes\('customers:read'\)/);
});

test('customer 360 requires CRM and contact scopes and returns the existing source-of-truth records', () => {
  assert.match(resources, /crm_customer_360_read[\s\S]*?deps\.requireScope\(identity, 'customers:read'\)/);
  assert.match(resources, /customer_image_identifications/);
  assert.match(resources, /customer_ai_consultations/);
  assert.match(resources, /customer_product_interests/);
  assert.match(resources, /monthlyPurchases/);
  assert.match(resources, /yearlyPurchases/);
  assert.match(resources, /orderDto\(row\)/);
  assert.match(resources, /safeInquiry\(item, true\)/);
});

test('support API omits internal messages and gates customer contact details', () => {
  assert.match(resources, /message\.internal !== true/);
  assert.match(resources, /identity\.scopes\.includes\('customers:read'\)/);
  assert.match(resources, /expectedUpdatedAt/);
  assert.match(scopes, /support:read/);
  assert.match(scopes, /support:write/);
});

test('warehouse API does not race a request already assigned to a warehouse operator', () => {
  assert.match(resources, /if \(request\.warehouse_assigned_to\) throw deps\.apiError\(409/);
  assert.match(resources, /reviewed_by=null/);
});

test('FORZA external capabilities do not claim vision, marking, or voice endpoints are available', () => {
  assert.match(resources, /vision_identification', available: false/);
  assert.match(resources, /marking_recognition', available: false/);
  assert.match(resources, /voice_consultation', available: false/);
  assert.match(resources, /customer_event_history', available: true/);
  assert.match(resources, /crm_customer_360_read/);
  assert.doesNotMatch(resources, /identityPlaceholder|identityHas/);
});
