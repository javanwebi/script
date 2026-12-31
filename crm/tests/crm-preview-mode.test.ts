import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthRouter } from '../server/auth.ts';
import { createSepidarCustomerImportRouter, redactHistoricalSepidarDocument } from '../server/routes/sepidarCustomerImportRoutes.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
type RegisteredRoute = { route?: { path: string; methods: Record<string, boolean> } };
function registeredRoutes(router: unknown): string[] {
  const layers = (router as { stack: RegisteredRoute[] }).stack;
  return layers.flatMap(({ route }) => route
    ? Object.entries(route.methods).filter(([, enabled]) => enabled).map(([method]) => `${method.toUpperCase()} ${route.path}`)
    : []);
}

test('the CRM app uses its active staff API stack and guards preview-only accounting simulation', () => {
  const server = read('crm/server.ts');
  const policy = server.indexOf('app.use(crmAuthorizationMiddleware)');
  const auth = server.indexOf('app.use(createAuthRouter())');
  const modules = server.indexOf('app.use(createModuleDataRouter())');
  assert.ok(policy >= 0 && auth > policy && modules > auth, 'route policy must precede the authenticated CRM routers');
  assert.doesNotMatch(server, /\/api\/crm-preview/);
  assert.match(server, /simulatePercentChange !== undefined && \(isSepidar \|\| process\.env\.CRM_PREVIEW_MODE !== '1'\)/);
  assert.match(server, /SEPIDAR_READ_ONLY/);
  assert.match(server, /app\.get\('\/api\/crm\/bootstrap', \(req, res\) =>/);
  assert.match(server, /filterRecordsByDataScope\(ctx, db\.contacts, db\)/);
});

test('the production mount exposes a guarded opt-in Sepidyar customer import', () => {
  const server = read('crm/server.ts');
  assert.match(server, /createSepidarCustomerImportRouter\(\{ statusOnly: true, allowProvisionedResources: true \}\)/);
  const routes = registeredRoutes(createSepidarCustomerImportRouter({ statusOnly: true, allowProvisionedResources: true })).sort();
  assert.deepEqual(routes, [
    'GET /api/crm/contacts/:id/sepidar',
    'GET /api/crm/contacts/:id/sepidar-documents',
    'GET /api/crm/contacts/:id/sepidyar-documents',
    'GET /api/crm/contacts/:id/sepidyar-profile',
    'GET /api/crm/sepidar/customer-import',
    'GET /api/crm/sepidar/prices',
    'GET /api/crm/sepidar/products',
    'GET /api/crm/sepidar/resource-preview',
    'GET /api/crm/sepidar/resources/:resource',
    'GET /api/crm/sepidar/stock',
    'GET /api/crm/sepidyar-v1/resources/:resource',
    'GET /api/crm/sepidyar-v1/sales-documents',
    'GET /api/crm/sepidyar-v1/status',
    'POST /api/crm/contacts/:id/sepidar/link',
    'POST /api/crm/sepidar/login-import',
    'POST /api/crm/sepidar/resource-preview',
    'POST /api/crm/sepidyar-v1/configure',
    'POST /api/crm/sepidyar-v1/sync',
  ]);
  const importRoutes=read('crm/server/routes/sepidarCustomerImportRoutes.ts');
  assert.match(importRoutes,/CRM_SEPIDYAR_LOGIN_IMPORT_ENABLED!=='1'/);
  assert.match(importRoutes,/req\.staffAuth\?\.isSuperAdmin/);
  assert.match(importRoutes,/router\.get\('\/api\/crm\/sepidar\/resources\/:resource',requireStaffAuth/);
  assert.match(importRoutes,/mode==='preview'/);
  assert.match(importRoutes,/mode==='apply'/);
  const integrations = read('crm/src/components/IntegrationsView.tsx');
  assert.match(integrations, /SepidyarLoginImportPanel/);
  assert.match(integrations, /getStaffBearerToken\(\)/);
  assert.ok(!routes.includes('POST /api/crm/sepidar/customer-import'));
  assert.ok(!registeredRoutes(createSepidarCustomerImportRouter()).includes('POST /api/crm/sepidar/customer-import'), 'legacy/default router must also remain non-importing');
  const sepidar = read('crm/server/sepidarV101Customer.ts');
  assert.match(sepidar, /method:'GET'/);
  assert.doesNotMatch(sepidar, /method\s*:\s*['"](?:POST|PUT|PATCH|DELETE)['"]/i);
});

test('staff login uses the supported auth endpoints and keeps bearer credentials in memory only', () => {
  const authRoutes = registeredRoutes(createAuthRouter());
  assert.ok(authRoutes.includes('GET /api/auth/status'));
  assert.ok(authRoutes.includes('POST /api/auth/login'));
  assert.ok(authRoutes.includes('POST /api/auth/setup-admin'));
  assert.ok(authRoutes.includes('GET /api/auth/me'));
  assert.ok(!authRoutes.some(route => route.includes('crm-preview')));
  const client = read('crm/src/services/crmApi.ts');
  assert.match(client, /let inMemoryAuthToken: string \| null = null/);
  assert.match(client, /\/api\/crm\/auth\/login/);
  assert.match(client, /credentials: 'same-origin'/);
  assert.match(client, /bearerMode/);
  const executableClient = client.replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(executableClient, /localStorage|sessionStorage|CRM_PREVIEW_MODE|crm-preview/);
});

test('the admin opens the standalone CRM bundle; no legacy preview VPS or Nginx installer is part of this contract', () => {
  const navigation = read('src/admin/adminCrmNavigation.ts');
  const admin = read('src/admin/AdminLayout.tsx');
  assert.match(navigation, /CRM_WORKSPACE_PATH = '\/crm\/'/);
  assert.match(admin, /href=\{CRM_WORKSPACE_PATH\}/);
  const pkg = JSON.parse(read('crm/package.json')) as { scripts: Record<string, string> };
  assert.match(pkg.scripts.build, /vite build/);
  assert.match(pkg.scripts.build, /node scripts\/build-server\.mjs/);
  const serverBuild = read('crm/scripts/build-server.mjs');
  assert.match(serverBuild, /outfile: 'dist\/server\.cjs'/);
  assert.match(serverBuild, /POSTGRESQL_FIELD_MAPPING\.md/);
  assert.match(serverBuild, /__CRM_RELEASE_MAPPING_TEXT__/);
  assert.equal(pkg.scripts.start, 'node dist/server.cjs');
  const release = read('ops/deploy-crm-bundle.py');
  assert.match(release, /CRM_RUNTIME_BACKEND.*postgres/);
  assert.match(release, /DATA_BACKEND.*postgres/);
  assert.match(release, /DATABASE_SCHEMA.*crm/);
  assert.match(release, /CRM_DATABASE_NAME.*sanatpish_crm/);
  assert.doesNotMatch(release, /deploy-crm-preview-vps/);
  assert.ok(!fs.existsSync(path.join(root, 'ops/deploy-crm-preview-vps.sh')));
});

test('historical ledger uses a read-only view and denies financial aliases without permission',()=>{
  const row={document_type:'invoices',external_document_id:10,price:50,note:'private',
    items:[{item_title:'Part',quantity:2,net_price:50,netPrice:50,amount:50,fee:25,secretObject:{price:50}}]};
  assert.deepEqual(redactHistoricalSepidarDocument(row,false),{
    document_type:'invoices',external_document_id:10,items:[{item_title:'Part',quantity:2}],
  });
  assert.equal(redactHistoricalSepidarDocument(row,true),row);
  const routes=read('crm/server/routes/sepidarCustomerImportRoutes.ts');
  assert.match(routes,/SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
  assert.match(routes,/relkind!=='v'/);
  assert.match(routes,/WHERE contact_id=\$1 AND document_type=ANY\(\$2::text\[\]\)/);
  assert.match(read('crm/server/authorization.ts'),/sepidar-documents', 'contacts', 'view', \{ record: 'contact' \}/);
});

test('FORZA summary stays gated to uniquely verified website identity', async()=>{
  const {readDossierForzaSummary}=await import('../server/dossierForzaSummary.ts');
  let calls=0;
  const client={query:async(sql:string,values:unknown[])=>{
    calls++;
    assert.match(sql,/l\.link_status='verified'/);
    assert.deepEqual(values,['contact-test']);
    return {rows:[]};
  }} as unknown as import('../../server/db/connection.ts').SqlClient;
  assert.deepEqual(await readDossierForzaSummary(client,'contact-test'),{status:'not_linked',consultations:[],imageIdentifications:[]});
  assert.equal(calls,1);
});
