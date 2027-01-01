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
    'GET /api/crm/sepidyar-v1/catalog-mapping',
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

test('Sepidyar catalog keeps last-good reference rows visible while sync is disabled and never invents prices',()=>{
  const routes=read('crm/server/routes/sepidarCustomerImportRoutes.ts');
  assert.match(routes,/SELECT source_binding,resources,enabled,state,generation FROM crm\.sepidyar_v1_sync_config WHERE id=1/);
  assert.match(routes,/row\.enabled===true\?\(state\.rows\[0\]\?\.state\?\?'pending'\):'disabled'/);
  assert.match(routes,/sourceRowCount,snapshotRowCount,snapshotTracked:hasSnapshot,mirrorStatus/);
  assert.match(routes,/sepidyar_v1_sync_snapshots WHERE source_binding=\$1 AND resource=\\'products\\' AND generation=\$2/);

  assert.match(routes,/snapshot\.generation=p\.generation/);
  assert.match(routes,/p\.generation=\$4/);
  assert.match(routes,/crm\.sepidyar_v1_stock_balances WHERE source_binding=\$1 AND generation=\$4/);
  assert.match(routes,/crm\.sepidyar_v1_sync_resource_state WHERE source_binding=\$1 AND resource=\$2 AND generation=\$3/);
  assert.match(routes,/s\.generation=\$2 AND s\.code=p\.sku/);
  const referenceReader=read('crm/server/sepidyarV1SyncService.ts');
  assert.match(referenceReader,/WHERE source_binding=\$1 AND generation=\$2 AND resource=\$3/);


  const panel=read('crm/src/components/SepidyarV1OperationalDataPanel.tsx');
  assert.match(panel,/همگام‌سازی سپیدیار غیرفعال است/);
  assert.match(panel,/برای قیمت‌گذاری یا رزرو قطعی قابل اتکا نیست/);
  assert.match(panel,/ردیف‌های snapshot/);
  const catalog=read('crm/src/components/PriceListsView.tsx');
  assert.match(catalog,/resource="products"/);
  assert.match(catalog,/resource="stockSummary"/);
  assert.match(catalog,/قیمت پایه رسمی سپیدار \(دریافت نشده\)/);
  assert.match(catalog,/قیمت مستقل/);
  assert.match(routes,/catalog-mapping/);
  assert.match(routes,/s\.code=p\.sku/);
  assert.match(routes,/count\(s\.external_id\)::int AS matches/);
  assert.match(routes,/count\(\*\) FILTER\(WHERE matches=1 AND sellable IS TRUE\)/);
  assert.match(routes,/count\(\*\) FILTER\(WHERE matches>1\)/);
  assert.match(routes,/source_sku_matches/);
  assert.match(routes,/bool_and\(is_active AND sellable\).*GROUP BY code/);

  assert.match(catalog,/uniquelyMapped/);
  assert.match(catalog,/بدون تطبیق/);
  assert.match(catalog,/ردیف snapshot/);
  assert.match(catalog,/catalogMapping\?\.status==='fresh'.*skuMatches/);
  const server=read('crm/server.ts');
  assert.match(server,/SEPIDAR_CATALOG_SYNC_REQUIRED/);
  assert.match(server,/SEPIDAR_PRODUCT_SKU_NOT_UNIQUE/);
  assert.match(server,/SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
  assert.match(server,/code=\$3/);
  assert.match(server,/bool_and\(is_active AND sellable\)/);

  assert.match(catalog,/قیمت‌های رسمی A تا E از منابع فعال و تأییدشده سپیدار دریافت نشده‌اند/);

  assert.doesNotMatch(catalog,/قیمت آن برای تمام لیست‌های A تا E محاسبه شد/);
  assert.doesNotMatch(catalog,/handleConfirmExcelImport|REAL EXCEL IMPORT MODAL|handleAddProduct|ADD PRODUCT MODAL/);
  assert.match(catalog,/editDraft\.prices\[pl\.id\] \?\? ''/);
  assert.match(catalog,/priceLists\.filter\(list=>\['A','B','C','D','E'\]\.includes\(list\.code\)\)/);
  assert.doesNotMatch(catalog,/item\.prices\[pl\.id\]\s*\?\?\s*item\.basePrice/);
  const excel=read('crm/src/utils/excel.ts');
  assert.match(excel,/it\.prices\[pl\.id\] \?\? ''/);
  assert.doesNotMatch(excel,/'موجودی انبار': it\.stockQuantity/);
  assert.doesNotMatch(excel,/'قیمت پایه': it\.basePrice/);
  const proformas=read('crm/src/components/ProformasView.tsx');
  assert.match(proformas,/catalogMapping\?\.status!=='fresh'/);
  assert.match(proformas,/exactMatches\.length===1/);
  assert.match(proformas,/formatStructuredValue\(item\.technicalSpecs\)/);
  assert.match(proformas,/formatStructuredValue\(item\.title\)/);
  assert.doesNotMatch(proformas,/const displayStructured/);

  assert.match(proformas,/sourceSkuMatches\?\.\[skuItem\.code\]!==1/);
  assert.match(proformas,/if\(price<=0\).*قیمت صریح و معتبر ثبت نشده است/s);
  assert.doesNotMatch(proformas,/accountingCode&&pli\.accountingCode|it\.title&&pli\.title/);



});

test('customer-facing drafts can only be published from the official Sepidyar document queue',()=>{
  const server=read('crm/server.ts');
  const start=server.indexOf("app.post('/api/crm/proformas/:id/send'");
  const end=server.indexOf("app.post('/api/crm/proformas/:id/customer-action'",start);
  assert.ok(start>=0&&end>start);
  const legacySend=server.slice(start,end);
  assert.match(legacySend,/OFFICIAL_SEPIDAR_QUEUE_REQUIRED/);
  assert.doesNotMatch(legacySend,/submitInquiryResponse|crmRepo\.update/);
  const view=read('crm/src/components/ProformasView.tsx');
  assert.doesNotMatch(view,/handleSendToCustomer/);
  assert.match(view,/پیش‌نویس CRM مستقیماً برای مشتری ارسال نمی‌شود/);
  assert.match(view,/صف پیش‌فاکتورهای رسمی سپیدار/);
});

test('CRM TypeScript permission and fulfillment status boundaries stay within declared unions',()=>{
  const proformas=read('crm/src/components/ProformasView.tsx');
  assert.match(proformas,/canExportProformas = canViewProformas/);
  assert.match(proformas,/handleCreateNewProforma\(\)/);
  assert.doesNotMatch(proformas,/handleCreateNewProforma\('manual'\)/);
  assert.doesNotMatch(proformas,/displayStructured/);
  const fulfillment=read('crm/server/routes/inventoryFulfillmentRoutes.ts');
  assert.match(fulfillment,/allowedSupplyStatuses\.has\(nextSupplyStatusValue\)/);
  assert.match(fulfillment,/nextSupplyStatusValue as typeof target\.supply_status/);
  assert.match(fulfillment,/nextQualityStatusValue as typeof target\.quality_status/);
});

test('warehouse UI separates manual stock adjustments and uses safe Persian date formatting',()=>{
  const warehouse=read('crm/src/components/warehouse/WarehouseOperationsView.tsx');
  assert.match(warehouse,/new Intl\.DateTimeFormat\('fa-IR-u-ca-persian'/);
  assert.match(warehouse,/تاریخ نامعتبر/);
  assert.match(warehouse,/دفتر تعدیلات دستی موجودی/);
  assert.match(warehouse,/موجودی رسمی سپیدار را تغییر نمی‌دهد/);
  const settings=read('crm/src/components/settings/SettingsGeneralPanels.tsx');
  assert.doesNotMatch(settings,/handleQuickAddCatalogItem/);
  assert.doesNotMatch(settings,/createPriceListItem/);
  assert.match(settings,/کاتالوگ کالا از سپیدار V1 مدیریت می‌شود/);
});

test('official Sepidar proforma publication rechecks owner, amount, stock and unique portal identity under row locks',()=>{
  const routes=read('crm/server/routes/sepidarProformaQueueRoutes.ts');
  assert.equal((routes.match(/FOR SHARE OF d FOR UPDATE OF q/g)||[]).length,2);
  assert.match(routes,/canonical\.get\(String\(row\.customer_party_ref\)\)/);
  assert.match(routes,/contactId!==row\.contact_id/);
  assert.match(routes,/readProformaAmountIntegrity\(client,binding,externalId\)/);
  assert.match(routes,/amount\.valid/);
  assert.match(routes,/stock\?\.status!=='reserved'/);
  assert.match(routes,/row\.status !== 'ready_to_send'/);
  assert.match(routes,/portalMatches\.length !== 1/);
  assert.match(routes,/PORTAL_IDENTITY_AMBIGUOUS/);
  assert.match(routes,/CUSTOMER_GRADE_REQUIRED/);
  assert.match(routes,/contact\.priceListId\?db\.priceLists\.find/);
  assert.match(routes,/\(grade\.id IS NOT NULL\) AS customer_grade_valid/);
  assert.match(routes,/grade\.code IN \('A','B','C','D','E'\)/);
  const component=read('crm/src/components/SepidarProformaQueueView.tsx');
  assert.match(component,/const displayStructured=formatStructuredValue/);
  assert.match(component,/canSendDocument=\(row:QueueRow\)=>row\.amount_valid===true/);
  assert.match(component,/amount_integrity_issue/);
  assert.match(component,/customer_grade_valid===true/);
  assert.match(component,/گرید فعال A تا E ندارد/);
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


test('quick sale UI sends canonical customer, discount and order fields and cannot invent a SKU or manual grade price',()=>{
  const view=read('crm/src/components/QuickSaleModal.tsx');
  assert.match(view,/newCustomer: customerMode === 'new'/);
  assert.match(view,/createOrderDirectly: createOrderImmediately/);
  assert.match(view,/discount:totals\.discountAmount/);
  assert.match(view,/catalogBySku\.get\(row\.sku\.trim\(\)\)/);
  assert.match(view,/readOnly\s+aria-label="قیمت معتبر گرید مشتری"/);
  assert.doesNotMatch(view,/\|\| 'INP'/);
  assert.doesNotMatch(view,/createOrder: createOrderImmediately/);
});
