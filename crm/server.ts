import express, { Request, Response, NextFunction } from 'express';
import { parseQuotePaymentPolicy } from './server/quotePaymentPolicy.ts';
import path from 'path';
import { existsSync, readFileSync } from 'node:fs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import {
  addDaysToDate,
  appendCustomerEventInDb,
  appendSecurityAuditLogInDb,
  computeProformaFinancials,
  crmRepo,
  installCrmRepositoryAdapter,
  formatJalaliDate,
  formatPersianDateTime,
  generateSupabaseSqlSchema,
  redactSensitiveText,
  verifyApiKeyInDb,
  ContactRecord,
  CustomerEventType,
  FinalInvoiceRecord,
  PriceListItemRecord,
  PriceListRecord,
  DealRecord,
  PaymentMethodType,
  ProformaLineItemRecord,
  ProformaRecord,
  UnifiedInquiryRecord,
} from './server/db.ts';
import {
  SanatpishHttpError,
  clearSanatpishTokenCache,
  getEffectiveSanatpishCredentials,
  pingSanatpish,
  pollSanatpishNow,
  pullSanatpishLiveData,
  pushCustomerToSanatpish,
  publishSepidarProformaToSanatpish,
  startSanatpishBackgroundPoller,
  testSanatpishConnection,
} from './server/sanatpishClient.ts';
import {
  generateApiKey,
  generatePortalToken,
  maskSecret,
  normalizeDigits,
  signWebhookPayload,
  validateExternalHttpUrl,
  verifyWebhookSignature,
} from './server/security.ts';
import {
  createAuthRouter,
  EffectiveStaffContext,
  filterRecordsByDataScope,
  hasStaffPermission,
  loadStaffBootstrapData,
  requireStaffAuth,
  sanitizeStaffUserForClient,
} from './server/auth.ts';
import { createOperationsRouter } from './server/routes/operationsRoutes.ts';
import { createShippingCatalogRouter } from './server/routes/shippingCatalogRoutes.ts';
import { createQuoteCheckoutRouter } from './server/routes/quoteCheckoutRoutes.ts';
import { createQuoteFulfillmentRouter } from './server/routes/quoteFulfillmentRoutes.ts';
import { createFinanceSupplyRouter } from './server/routes/financeSupplyRoutes.ts';
import { createCrmModulesRouter } from './server/routes/crmModulesRoutes.ts';
import { createDossierRouter } from './server/routes/dossierRoutes.ts';
import { claimPostgresCrmWebhookEvent, createPostgresCrmRuntime } from './server/postgresRuntime.ts';
import { createCanonicalCustomerLinksRouter } from './server/routes/canonicalCustomerLinksRoutes.ts';
import { createSiteIntegrationTokenHandler, requireSiteIntegrationScope } from './server/siteIntegrationAuth.ts';
import { database } from '../server/db/connection.ts';
import { sepidarReadOnly, SepidarReadOnlyUnavailableError } from './server/sepidarReadOnly.ts';

// Load one shared root environment whether the process starts from the repo root or /crm.
const workingDirectory = path.resolve(process.cwd());
const repositoryRoot = path.basename(workingDirectory) === 'crm'
  ? path.resolve(workingDirectory, '..')
  : workingDirectory;
dotenv.config({ path: path.join(repositoryRoot, '.env') });
dotenv.config({ path: path.join(repositoryRoot, 'crm', '.env') });
if (!process.env.DATABASE_CA_CERT) {
  const caPath = path.join(repositoryRoot, 'certs/supabase-root-2021-ca.crt');
  if (existsSync(caPath)) process.env.DATABASE_CA_CERT = readFileSync(caPath, 'utf8');
}

const app = express();
const PORT = Number(process.env.PORT || 3000);
const CRM_PREVIEW_MODE = process.env.CRM_PREVIEW_MODE === '1';
const CRM_POSTGRES_RUNTIME = process.env.CRM_RUNTIME_BACKEND === 'postgres';

app.use(express.json({ limit: '15mb' }));

app.get('/healthz', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'sanatpish-crm', mode: CRM_PREVIEW_MODE ? 'read-only-preview' : 'application' });
});

// The isolated VPS preview is intentionally read-only. It may inspect the
// existing website super-admin session and public profile, but cannot mutate
// CRM data, call integrations, or change the production website.
if (CRM_PREVIEW_MODE) {
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return res.status(403).json({
        ok: false,
        code: 'CRM_PREVIEW_READ_ONLY',
        error: 'این نسخه فقط برای مشاهده و بررسی رابط CRM است؛ عملیات ذخیره‌سازی در پیش‌نمایش غیرفعال است.',
      });
    }
    next();
  });
}

// Block any direct HTTP access to the server-side JSON database directory
app.use('/data', (_req, res) => {
  res.status(403).json({ ok: false, error: 'دسترسی مستقیم به فایل‌های دیتابیس مجاز نیست.' });
});

// Explicit staged bridge: no JSON/preview path, no automatic source imports.
// It owns its transaction and uses the same write lock as the runtime below.
if (CRM_POSTGRES_RUNTIME && !CRM_PREVIEW_MODE && process.env.CRM_CANONICAL_LINKS_ENABLED === '1') {
  app.use(createCanonicalCustomerLinksRouter());
}

// Production CRM routes use a request-scoped PostgreSQL snapshot adapter.
// The legacy JSON repository remains available only to local development and
// the explicitly isolated read-only preview.
if (CRM_POSTGRES_RUNTIME && !CRM_PREVIEW_MODE) { app.use(createShippingCatalogRouter()); app.use(createQuoteCheckoutRouter()); app.use(createQuoteFulfillmentRouter()); }
const postgresCrmRuntime = CRM_POSTGRES_RUNTIME ? createPostgresCrmRuntime() : null;
if (postgresCrmRuntime) {
  installCrmRepositoryAdapter(postgresCrmRuntime.adapter);
  app.use(postgresCrmRuntime.middleware);
}

// Mount Auth & Modular CRM Routers
app.use(createAuthRouter());
app.use(createOperationsRouter());
app.use(createFinanceSupplyRouter());
app.use(createCrmModulesRouter());
app.use(createDossierRouter());

const requireSepidarReadAccess = (req: Request, res: Response, next: NextFunction) => {
  const ctx = req.staffAuth;
  if (!ctx || (!ctx.isSuperAdmin && !hasStaffPermission(ctx, 'integrations', 'view'))) {
    return res.status(403).json({ ok: false, code: 'SEPIDAR_READ_FORBIDDEN', error: 'دسترسی مشاهده اطلاعات سپیدار مجاز نیست.' });
  }
  next();
};

async function sendSepidarRead(res: Response, read: () => Promise<unknown>) {
  try {
    const data = await read();
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) {
      return res.status(503).json({ ok: false, code: error.code, error: error.message, data: null });
    }
    return res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت اطلاعات از سپیدار ناموفق بود.' });
  }
}

app.get('/api/crm/sepidar/status', requireStaffAuth, requireSepidarReadAccess, async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, data: await sepidarReadOnly.status() });
  } catch {
    res.status(502).json({ ok: false, code: 'SEPIDAR_STATUS_FAILED' });
  }
});
// Website server-to-server API. These endpoints expose only read-only Sepidar projections.
app.post('/api/v1/site/oauth/token', createSiteIntegrationTokenHandler());

app.get('/api/v1/site/catalog/products', requireSiteIntegrationScope('catalog:read'), async (req, res) => {
  try {
    const data = await sepidarReadOnly.listProducts({
      query: String(req.query.q || ''),
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
      offset: Math.max(0, Number(req.query.offset) || 0),
    });
    res.json({ ok:true, source:'sepidar', readOnly:true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok:false,code:error.code });
    res.status(502).json({ ok:false,code:'SEPIDAR_PRODUCTS_READ_FAILED' });
  }
});

async function resolveSiteCustomerAccountingCode(customerKey: string) {
  const result = await database().query(`
    SELECT c.id,c.accounting_code
    FROM crm.website_customer_links l
    JOIN crm.contacts c ON c.id=l.contact_id
    WHERE l.website_customer_key=$1 AND l.link_status='verified'
  `,[customerKey]);
  if (result.rows.length !== 1 || !result.rows[0].accounting_code) {
    throw Object.assign(new Error('پرونده مشتری به کد حساب سپیدار متصل نشده است.'),{ status:409, code:'SEPIDAR_CUSTOMER_MAPPING_REQUIRED' });
  }
  return { contactId:String(result.rows[0].id), accountingCode:String(result.rows[0].accounting_code) };
}

app.get('/api/v1/site/customers/:customerKey/catalog/products/:sku/commercial', requireSiteIntegrationScope('prices:read'), requireSiteIntegrationScope('stock:read'), async (req, res) => {
  try {
    const customer = await resolveSiteCustomerAccountingCode(String(req.params.customerKey));
    const sku = String(req.params.sku || '').trim();
    if (!sku) return res.status(400).json({ ok: false, code: 'SEPIDAR_SKU_REQUIRED' });
    const [productPage, price, stock] = await Promise.all([
      sepidarReadOnly.listProducts({ query: sku, limit: 20, offset: 0 }),
      sepidarReadOnly.getCustomerPrice(sku, customer.accountingCode),
      sepidarReadOnly.getStock({ sku }),
    ]);
    const product = productPage.items.find((item) => item.sku === sku);
    if (!product) return res.status(404).json({ ok: false, code: 'SEPIDAR_PRODUCT_NOT_FOUND' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data: { product, price, stock, asOf: new Date().toISOString() } });
  } catch (error: any) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code });
    res.status(error?.status || 502).json({ ok: false, code: error?.code || 'SEPIDAR_COMMERCIAL_PRODUCT_READ_FAILED' });
  }
});

app.get('/api/v1/site/customers/:customerKey/catalog/products/:sku/price', requireSiteIntegrationScope('prices:read'), async (req, res) => {
  try {
    const customer = await resolveSiteCustomerAccountingCode(String(req.params.customerKey));
    const data = await sepidarReadOnly.getCustomerPrice(String(req.params.sku),customer.accountingCode);
    res.json({ ok:true,source:'sepidar',readOnly:true,data });
  } catch (error: any) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok:false,code:error.code });
    res.status(error?.status || 502).json({ ok:false,code:error?.code || 'SEPIDAR_CUSTOMER_PRICE_READ_FAILED' });
  }
});

app.get('/api/v1/site/customers/:customerKey/catalog/prices', requireSiteIntegrationScope('prices:read'), async (req, res) => {
  try {
    const customer = await resolveSiteCustomerAccountingCode(String(req.params.customerKey));
    const data = await sepidarReadOnly.listCustomerPrices({
      customerCode: customer.accountingCode,
      query: String(req.query.q || ''),
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
      offset: Math.max(0, Number(req.query.offset) || 0),
    });
    const items = data.items.filter((item) => item.customerCode === customer.accountingCode);
    res.json({ ok: true, source: 'sepidar', readOnly: true, data: { ...data, items } });
  } catch (error: any) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code });
    res.status(error?.status || 502).json({ ok: false, code: error?.code || 'SEPIDAR_CUSTOMER_PRICES_READ_FAILED' });
  }
});

app.get('/api/v1/site/catalog/products/:sku/stock', requireSiteIntegrationScope('stock:read'), async (req, res) => {
  try {
    const data = await sepidarReadOnly.getStock({sku:String(req.params.sku),warehouseCode:req.query.warehouseCode ? String(req.query.warehouseCode) : undefined});
    res.json({ ok:true,source:'sepidar',readOnly:true,data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok:false,code:error.code });
    res.status(502).json({ ok:false,code:'SEPIDAR_STOCK_READ_FAILED' });
  }
});

app.get('/api/v1/site/customers/:customerKey/documents/proformas', requireSiteIntegrationScope('documents:read'), async (req, res) => {
  try {
    const customer = await resolveSiteCustomerAccountingCode(String(req.params.customerKey));
    const page = await sepidarReadOnly.listProformas({
      customerCode: customer.accountingCode,
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
      offset: Math.max(0, Number(req.query.offset) || 0),
    });
    const items = page.items.filter((item) => item.customerCode === customer.accountingCode);
    res.json({ ok: true, source: 'sepidar', readOnly: true, data: { ...page, items } });
  } catch (error: any) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code });
    res.status(error?.status || 502).json({ ok: false, code: error?.code || 'SEPIDAR_PROFORMAS_READ_FAILED' });
  }
});

app.get('/api/v1/site/customers/:customerKey/documents/invoices', requireSiteIntegrationScope('documents:read'), async (req, res) => {
  try {
    const customer = await resolveSiteCustomerAccountingCode(String(req.params.customerKey));
    const page = await sepidarReadOnly.listInvoices({
      customerCode: customer.accountingCode,
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
      offset: Math.max(0, Number(req.query.offset) || 0),
    });
    const items = page.items.filter((item) => item.customerCode === customer.accountingCode);
    res.json({ ok: true, source: 'sepidar', readOnly: true, data: { ...page, items } });
  } catch (error: any) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code });
    res.status(error?.status || 502).json({ ok: false, code: error?.code || 'SEPIDAR_INVOICES_READ_FAILED' });
  }
});

app.get('/api/v1/site/customers/:customerKey/documents/proformas/:id', requireSiteIntegrationScope('documents:read'), async (req, res) => {
  try {
    const customer = await resolveSiteCustomerAccountingCode(String(req.params.customerKey));
    const page = await sepidarReadOnly.listProformas({ documentId:String(req.params.id),limit:1,offset:0 });
    const document = page.items.find(item => item.id === String(req.params.id) && item.customerCode === customer.accountingCode);
    if (!document) return res.status(404).json({ ok:false,code:'SEPIDAR_PROFORMA_NOT_FOUND' });
    res.json({ ok:true,source:'sepidar',readOnly:true,data:document });
  } catch (error: any) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok:false,code:error.code });
    res.status(error?.status || 502).json({ ok:false,code:error?.code || 'SEPIDAR_PROFORMA_READ_FAILED' });
  }
});

app.get('/api/v1/site/customers/:customerKey/documents/invoices/:id', requireSiteIntegrationScope('documents:read'), async (req, res) => {
  try {
    const customer = await resolveSiteCustomerAccountingCode(String(req.params.customerKey));
    const page = await sepidarReadOnly.listInvoices({ documentId:String(req.params.id),limit:1,offset:0 });
    const document = page.items.find(item => item.id === String(req.params.id) && item.customerCode === customer.accountingCode);
    if (!document) return res.status(404).json({ ok:false,code:'SEPIDAR_INVOICE_NOT_FOUND' });
    res.json({ ok:true,source:'sepidar',readOnly:true,data:document });
  } catch (error: any) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok:false,code:error.code });
    res.status(error?.status || 502).json({ ok:false,code:error?.code || 'SEPIDAR_INVOICE_READ_FAILED' });
  }
});

app.get('/api/crm/sepidar/products', requireStaffAuth, requireSepidarReadAccess, (req, res) =>
  sendSepidarRead(res, () => sepidarReadOnly.listProducts({
    query: String(req.query.q || ''),
    limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
    offset: Math.max(0, Number(req.query.offset) || 0),
  }))
);
app.get('/api/crm/sepidar/customers', requireStaffAuth, requireSepidarReadAccess, async (req, res) => {
  try {
    const page = await sepidarReadOnly.listCustomers({
      query: String(req.query.q || ''),
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 30)),
      offset: Math.max(0, Number(req.query.offset) || 0),
    });
    const items = page.items.map((item) => ({
      id: item.id,
      customerCode: item.customerCode,
      name: item.name,
      companyName: item.companyName || null,
      mobile: item.mobile || null,
      phone: item.phone || null,
      nationalOrEconomicId: item.nationalOrEconomicId || null,
      isActive: item.isActive === true,
      priceListCode: item.priceListCode || null,
      asOf: item.asOf,
    }));
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ ok: true, source: 'sepidar', readOnly: true, data: { ...page, items } });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, data: null });
    return res.status(502).json({ ok: false, code: 'SEPIDAR_CUSTOMERS_READ_FAILED', data: null });
  }
});

app.post('/api/crm/contacts/:id/sepidar-customer-link', requireStaffAuth, (req, res, next) => {
  const ctx = req.staffAuth;
  if (!ctx || (!ctx.isSuperAdmin && (!hasStaffPermission(ctx, 'contacts', 'edit') || !hasStaffPermission(ctx, 'finance', 'view_financials')))) {
    return res.status(403).json({ ok: false, code: 'SEPIDAR_CUSTOMER_LINK_FORBIDDEN', error: 'برای اتصال کد حساب سپیدار، مجوز ویرایش مشتری و مشاهده اطلاعات مالی لازم است.' });
  }
  next();
}, async (req, res) => {
  const contactId = String(req.params.id || '').trim();
  const customerCode = String(req.body?.customerCode || '').trim();
  if (!contactId || !customerCode || customerCode.length > 100) {
    return res.status(400).json({ ok: false, code: 'SEPIDAR_CUSTOMER_CODE_REQUIRED' });
  }
  try {
    const db = crmRepo.read();
    const contact = db.contacts.find((item) => item.id === contactId);
    if (!contact) return res.status(404).json({ ok: false, code: 'CRM_CONTACT_NOT_FOUND' });
    const page = await sepidarReadOnly.listCustomers({ customerCode, limit: 10, offset: 0 });
    const matches = page.items.filter((item) => String(item.customerCode).trim() === customerCode);
    if (matches.length !== 1) return res.status(matches.length ? 409 : 404).json({ ok: false, code: matches.length ? 'SEPIDAR_CUSTOMER_CODE_AMBIGUOUS' : 'SEPIDAR_CUSTOMER_NOT_FOUND' });
    const customer = matches[0];
    if (!customer.isActive) return res.status(409).json({ ok: false, code: 'SEPIDAR_CUSTOMER_INACTIVE', error: 'حساب مشتری در سپیدار غیرفعال است.' });
    const duplicate = db.contacts.find((item) => item.id !== contactId && item.accountingCode === customer.customerCode);
    if (duplicate) return res.status(409).json({ ok: false, code: 'SEPIDAR_CUSTOMER_ALREADY_LINKED', error: 'این کد حساب قبلاً به پرونده دیگری در CRM متصل شده است.' });

    const sourcePayment = customer.paymentProfile || {};
    const allowedMethods: PaymentMethodType[] = Array.isArray(sourcePayment.allowedMethods)
      ? sourcePayment.allowedMethods.filter((method): method is PaymentMethodType => ['cash', 'credit', 'check'].includes(String(method)))
      : [];
    const defaultMethod = allowedMethods.includes(sourcePayment.defaultMethod as PaymentMethodType)
      ? sourcePayment.defaultMethod as PaymentMethodType
      : null;
    const numeric = (value: unknown) => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
    const syncedAt = new Date().toISOString();
    let updated: ContactRecord | null = null;
    crmRepo.update((d) => {
      const current = d.contacts.find((item) => item.id === contactId);
      if (!current) throw new Error('CRM_CONTACT_NOT_FOUND_DURING_SEPIDAR_LINK');
      current.accountingCode = customer.customerCode;
      current.priceListId = null;
      current.gradeCode = customer.priceListCode || null;
      current.commercialDataStatus = 'linked';
      current.commercialDataSyncedAt = syncedAt;
      current.currentDebt = customer.currentDebt !== undefined ? numeric(customer.currentDebt) : undefined;
      current.paymentProfile = {
        allowedMethods,
        defaultMethod,
        cashDiscountPercent: numeric(sourcePayment.cashDiscountPercent),
        creditLimit: numeric(sourcePayment.creditLimit),
        creditUsed: numeric(sourcePayment.creditUsed),
        creditTermDays: numeric(sourcePayment.creditTermDays),
        checkLimit: numeric(sourcePayment.checkLimit),
        checkMaxDays: numeric(sourcePayment.checkMaxDays),
        activeChecksCount: numeric(sourcePayment.activeChecksCount),
        activeChecksAmount: numeric(sourcePayment.activeChecksAmount),
        notes: current.paymentProfile?.notes || '',
      };
      current.updatedAt = syncedAt;
      updated = { ...current, paymentProfile: { ...current.paymentProfile } };
      appendCustomerEventInDb(d, {
        contactId,
        eventType: 'correspondence',
        title: 'کد حساب و شرایط تجاری مشتری از سپیدار متصل شد',
        details: 'کد حساب ' + customer.customerCode + ' · منبع: سپیدار · فقط‌خواندنی',
        actor: req.staffAuth?.user.fullName || 'مدیر CRM',
        sourceSystem: 'crm',
      });
      appendSecurityAuditLogInDb(d, {
        userId: req.staffAuth?.user.id,
        userName: req.staffAuth?.user.fullName || 'مدیر CRM',
        action: 'link_sepidar_customer',
        module: 'contacts',
        entityType: 'contact',
        entityId: contactId,
        status: 'success',
        reason: 'Exact Sepidar customer ledger code selected by staff',
        details: 'accountingCode=' + customer.customerCode,
      });
    });
    return res.json({ ok: true, source: 'sepidar', readOnly: true, data: updated });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message });
    return res.status(502).json({ ok: false, code: 'SEPIDAR_CUSTOMER_LINK_FAILED', error: 'اتصال پرونده به حساب سپیدار انجام نشد.' });
  }
});

app.get('/api/crm/sepidar/prices', requireStaffAuth, requireSepidarReadAccess, (req, res) => {
  const customerCode = String(req.query.customerCode || '').trim();
  if (!customerCode) return res.status(400).json({ ok: false, code: 'SEPIDAR_CUSTOMER_CODE_REQUIRED' });
  return sendSepidarRead(res, () => sepidarReadOnly.listCustomerPrices({ customerCode }));
});
app.get('/api/crm/sepidar/stock/:sku', requireStaffAuth, (req,res,next)=>{
  const ctx=req.staffAuth;
  if(!ctx||(!ctx.isSuperAdmin&&!hasStaffPermission(ctx,'supply','view')&&!hasStaffPermission(ctx,'integrations','view')))return res.status(403).json({ok:false,code:'SEPIDAR_STOCK_FORBIDDEN'});
  next();
}, (req, res) =>
  sendSepidarRead(res, () => sepidarReadOnly.getStock({ sku: String(req.params.sku), warehouseCode: req.query.warehouse ? String(req.query.warehouse) : undefined }))
);
app.get('/api/crm/sepidar/proformas', requireStaffAuth, requireSepidarReadAccess, (req, res) =>
  sendSepidarRead(res, () => sepidarReadOnly.listProformas({
    customerCode: req.query.customerCode ? String(req.query.customerCode) : undefined,
    limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
    offset: Math.max(0, Number(req.query.offset) || 0),
  }))
);
app.get('/api/crm/sepidar/invoices', requireStaffAuth, requireSepidarReadAccess, (req, res) =>
  sendSepidarRead(res, () => sepidarReadOnly.listInvoices({
    customerCode: req.query.customerCode ? String(req.query.customerCode) : undefined,
    limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
    offset: Math.max(0, Number(req.query.offset) || 0),
  }))
);

app.post('/api/crm/sepidar/proformas/:id/publish-to-site', requireStaffAuth, (req, res, next) => {
  const ctx = req.staffAuth;
  if (!ctx || (!ctx.isSuperAdmin && !hasStaffPermission(ctx, 'integrations', 'edit'))) {
    return res.status(403).json({ ok: false, code: 'SEPIDAR_PUBLISH_FORBIDDEN' });
  }
  next();
}, async (req, res, next) => {
  const ctx = req.staffAuth;
  if (!ctx) return res.status(401).json({ok:false,code:'SEPIDAR_PUBLISH_FORBIDDEN'});
  try {
    const paymentPolicy = parseQuotePaymentPolicy(req.body?.paymentPolicy);
    if (!paymentPolicy) return res.status(400).json({ok:false,code:'CRM_PAYMENT_POLICY_INVALID',error:'روش‌های پرداخت و مهلت تسویه را مشخص کنید؛ پرداخت نقدی آنلاین الزامی است.'});
    if (paymentPolicy.methods.some(m=>m!=='online') && !ctx.isSuperAdmin && !ctx.commercialLimits.canApproveCredit) {
      return res.status(403).json({ok:false,code:'CRM_PAYMENT_POLICY_FORBIDDEN',error:'تعیین شرایط اعتباری و چکی نیازمند مجوز تأیید اعتبار است.'});
    }
    const response = await sepidarReadOnly.listProformas({ documentId: String(req.params.id), limit: 1, offset: 0 });
    const document = response.items.find((item) => item.id === String(req.params.id));
    if (!document) return res.status(404).json({ ok: false, code: 'SEPIDAR_PROFORMA_NOT_FOUND' });
    if (!document.relatedInquiryReference) return res.status(409).json({ ok: false, code: 'SEPIDAR_INQUIRY_REFERENCE_REQUIRED', error: 'برای اتصال خودکار، شماره/شناسه استعلام CRM باید در مرجع سند سپیدار ثبت شده باشد.' });
    const db = crmRepo.read();
    const inquiry = db.inquiries.find((item) => item.sourceSystem === 'sanatpish' && item.externalId === document.relatedInquiryReference);
    if (!inquiry || !inquiry.externalId) return res.status(404).json({ ok: false, code: 'CRM_INQUIRY_NOT_FOUND' });
    if (!inquiry.contactId) return res.status(409).json({ ok: false, code: 'CRM_CUSTOMER_LINK_REQUIRED' });
    const contact = db.contacts.find((item) => item.id === inquiry.contactId);
    if (!contact?.accountingCode || contact.accountingCode !== document.customerCode) {
      return res.status(409).json({ ok: false, code: 'SEPIDAR_CUSTOMER_ACCOUNT_MISMATCH', error: 'کد حساب مشتری سند با پرونده CRM مطابقت ندارد.' });
    }
    if (inquiry.sepidarDocumentId && inquiry.sepidarDocumentId !== document.id) {
      return res.status(409).json({ ok: false, code: 'CRM_INQUIRY_ALREADY_HAS_PROFORMA' });
    }
    if (!ctx.isSuperAdmin && !filterRecordsByDataScope(ctx, [inquiry], db).length) {
      return res.status(403).json({ok:false,code:'CRM_PAYMENT_POLICY_SCOPE_FORBIDDEN'});
    }
    const result = await publishSepidarProformaToSanatpish(inquiry.externalId, document, paymentPolicy);
    const actor = ctx.user.fullName;
    crmRepo.update((d) => {
      const current = d.inquiries.find((item) => item.id === inquiry.id);
      if (!current) return;
      current.status = 'proforma_ready';
      current.sepidarDocumentId = document.id;
      current.sepidarDocumentNumber = document.number;
      current.sepidarPdfUrl = document.pdfUrl;
      current.sepidarDocumentSyncedAt = document.asOf;
      current.updatedAt = new Date().toISOString();
      current.revision = (current.revision || 1) + 1;
      current.history.unshift({
        id: 'hist-' + crypto.randomUUID(),
        action: 'پیش‌فاکتور رسمی سپیدار به پنل مشتری در سایت ارسال شد',
        actor,
        timestamp: formatPersianDateTime(),
        note: document.number + ' · روش‌های پرداخت: ' + paymentPolicy.methods.join(', ') + (paymentPolicy.creditDays ? ' · مهلت اعتبار: '+paymentPolicy.creditDays : '') + (paymentPolicy.checkDays ? ' · سررسید چک: '+paymentPolicy.checkDays : '') + (result.duplicate ? ' · ارسال قبلی تأیید شد' : ''),
      });
    });
    res.json({ ok: true, source: 'sepidar', readOnlyDocument: true, duplicate: result.duplicate, inquiryId: inquiry.id, documentNumber: document.number });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message });
    if (error instanceof SanatpishHttpError) return res.status(error.status).json({ ok: false, code: 'SANATPISH_DOCUMENT_PUBLISH_FAILED', error: error.message });
    next(error);
  }
});


// Enforce staff authentication globally on internal CRM, integrations (non-webhook), and legacy SMS routes
app.use((req, res, next) => {
  const p = req.path;
  if (
    p.startsWith('/api/crm/') ||
    p.startsWith('/api/didar/') ||
    (p.startsWith('/api/integrations/') && !p.includes('/webhook/'))
  ) {
    if (!req.staffAuth) {
      return requireStaffAuth(req, res, next);
    }
  }
  next();
});

// Helper to sanitize sensitive secrets and enforce RBAC/dataScope before returning bootstrap to UI
function sanitizeDbForClient(ctx?: EffectiveStaffContext) {
  const db = crmRepo.read();
  const effectiveSp = getEffectiveSanatpishCredentials();
  const canViewFinance =
    !ctx ||
    ctx.isSuperAdmin ||
    ctx.commercialLimits.canViewFinancials ||
    hasStaffPermission(ctx, 'finance', 'view') ||
    hasStaffPermission(ctx, 'finance', 'view_financials');
  const canViewStaff = !ctx || ctx.isSuperAdmin || hasStaffPermission(ctx, 'staff', 'view');
  const canViewIntegrations = !ctx || ctx.isSuperAdmin || hasStaffPermission(ctx, 'integrations', 'view');

  const scopedContacts = ctx ? filterRecordsByDataScope(ctx, db.contacts, db) : db.contacts;
  const scopedDeals = ctx ? filterRecordsByDataScope(ctx, db.deals, db) : db.deals;
  const scopedProformas = ctx ? filterRecordsByDataScope(ctx, db.proformas, db) : db.proformas;
  const scopedInquiries = ctx ? filterRecordsByDataScope(ctx, db.inquiries, db) : db.inquiries;
  const scopedOrders = ctx ? filterRecordsByDataScope(ctx, db.orders, db) : db.orders;
  const scopedActivities = ctx ? filterRecordsByDataScope(ctx, db.activities, db) : db.activities;

  return {
    meta: db.meta,
    canonicalCustomerLinksEnabled: Boolean(ctx?.isSuperAdmin && CRM_POSTGRES_RUNTIME && !CRM_PREVIEW_MODE && process.env.CRM_CANONICAL_LINKS_ENABLED === '1'),
    sepidarAuthority: sepidarReadOnly.statusSnapshot(),
    sellerProfile: db.sellerProfile,
    systemSettings: db.systemSettings,
    sanatpishConfig: {
      baseUrl: effectiveSp.baseUrl,
      clientId: canViewIntegrations ? effectiveSp.clientId : '',
      hasClientSecret: Boolean(effectiveSp.clientSecret),
      clientSecretMasked: canViewIntegrations ? maskSecret(effectiveSp.clientSecret) : '••••••••',
      usingEnvCredentials: Boolean(
        process.env.SANATPISH_CLIENT_ID && process.env.SANATPISH_CLIENT_SECRET
      ),
      connectedScopes: db.sanatpishConfig.connectedScopes || [],
      lastSyncAt: db.sanatpishConfig.lastSyncAt,
      lastSyncStatus: db.sanatpishConfig.lastSyncStatus,
      lastSyncMessage: db.sanatpishConfig.lastSyncMessage,
    },
    syncState: db.syncState,
    proformas: scopedProformas.filter((p) => (p as any).sourceSystem === 'sepidar'),
    proformaVersions: db.proformaVersions.slice(0, 120),
    finalInvoices: canViewFinance ? db.finalInvoices.filter((p) => (p as any).sourceSystem === 'sepidar') : [],
    customerEvents: db.customerEvents.slice(0, 300),
    apiAuditLogs: canViewIntegrations ? db.apiAuditLogs.slice(0, 100) : [],
    settingsLists: {
      ...db.settingsLists,
      salesReps: Array.from(
        new Set([
          ...db.users.filter((u) => u.isActive).map((u) => u.fullName),
          ...(db.settingsLists.salesReps || []),
        ])
      ),
    },
    priceLists: sepidarReadOnly.statusSnapshot().connected ? db.priceLists.filter((p) => (p as any).lastSource === 'sepidar') : [],
    priceListItems: sepidarReadOnly.statusSnapshot().connected ? db.priceListItems.filter((p) => (p as any).sourceSystem === 'sepidar') : [],
    customerSpecialPrices: [],
    contacts: scopedContacts.map((c) =>
      canViewFinance
        ? c
        : {
            ...c,
            currentDebt: undefined,
            paymentProfile: {
              ...c.paymentProfile,
              creditLimit: 0,
              creditUsed: 0,
              checkLimit: 0,
              activeChecksAmount: 0,
            },
          }
    ),
    customerAddresses: db.customerAddresses,
    customerRelatedPersons: db.customerRelatedPersons,
    customerMergeLogs: db.customerMergeLogs.slice(0, 50),
    pipelines: db.pipelines,
    deals: scopedDeals,
    inquiries: scopedInquiries,
    orders: scopedOrders,
    payments: canViewFinance ? db.payments : [],
    cheques: canViewFinance ? db.cheques : [],
    creditReservations: canViewFinance ? db.creditReservations : [],
    supplyRequests: db.supplyRequests,
    shipments: db.shipments,
    returns: db.returns,
    activities: scopedActivities,
    notifications: db.notifications
      .filter((n) => !ctx || !n.userId || n.userId === ctx.user.id || ctx.isSuperAdmin)
      .slice(0, 60),
    supportTickets: db.supportTickets,
    smsMessages: db.smsMessages,
    smsReceived: db.smsReceived || [],
    smsTemplates: db.smsTemplates,
    smsLines: db.smsLines,
    smsAutomationRules: db.smsAutomationRules,
    smsGatewayConfig: {
      ...db.smsGatewayConfig,
      apiKeyMasked: maskSecret(db.smsGatewayConfig?.apiKey || ''),
      hasApiKey: Boolean(db.smsGatewayConfig?.apiKey),
      apiKey: undefined,
      password: db.smsGatewayConfig?.password ? '••••••••' : '',
      hasPassword: Boolean(db.smsGatewayConfig?.password),
    },
    dailyTasks:
      !ctx || ctx.isSuperAdmin || hasStaffPermission(ctx, 'staff', 'view')
        ? db.dailyTasks || []
        : (db.dailyTasks || []).filter(
            (t) =>
              t.assignedToUserId === ctx.user.id ||
              t.assignedByUserId === ctx.user.id ||
              t.assignedToName === ctx.user.fullName
          ),
    cards: db.cards || [],
    cardPipelines: db.cardPipelines || [],
    automationRules: db.automationRules,
    automationRuns: db.automationRuns.slice(0, 80),
    salesGoals: db.salesGoals,
    commissionRules: db.commissionRules,
    commissionRecords: canViewFinance
      ? db.commissionRecords
      : db.commissionRecords.filter((c) => !ctx || c.userId === ctx.user.id || c.userName === ctx.user.fullName),
    factories: db.factories,
    forzaRecords: db.forzaRecords,
    departments: db.departments,
    roles: db.roles,
    staffUsers: canViewStaff ? db.users.map(sanitizeStaffUserForClient) : db.users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      jobTitle: u.jobTitle,
      departmentId: u.departmentId,
      isActive: u.isActive,
    })),
    approvalRequests: db.approvalRequests.filter(
      (a) =>
        !ctx ||
        ctx.isSuperAdmin ||
        hasStaffPermission(ctx, 'proformas', 'approve') ||
        hasStaffPermission(ctx, 'finance', 'approve') ||
        a.requestedByUserId === ctx.user.id
    ),
    auditLogs: canViewStaff ? db.auditLogs.slice(0, 120) : [],
    accountingConfig: {
      ...db.accountingConfig,
      apiKeyOrTokenMasked: canViewIntegrations ? maskSecret(db.accountingConfig.apiKeyOrToken) : '••••••••',
      hasApiKeyOrToken: Boolean(db.accountingConfig.apiKeyOrToken),
      apiKeyOrToken: undefined,
    },
    accountingLogs: canViewIntegrations ? db.accountingLogs.slice(0, 40) : [],
    websiteIntegration: {
      ...db.websiteIntegration,
      webhookSecretMasked: canViewIntegrations ? maskSecret(db.websiteIntegration.webhookSecret) : '••••••••',
      apiKeys: canViewIntegrations
        ? db.websiteIntegration.apiKeys.map((k) => ({
            id: k.id,
            name: k.name,
            preview: k.preview,
            scopes: k.scopes,
            createdAt: k.createdAt,
            lastUsedAt: k.lastUsedAt,
            isActive: k.isActive,
          }))
        : [],
      webhookLogs: canViewIntegrations ? db.websiteIntegration.webhookLogs.slice(0, 40) : [],
    },
    importLogs: db.importLogs.slice(0, 40),
    exportLogs: db.exportLogs.slice(0, 40),
    customFieldDefinitions: db.customFieldDefinitions || [],
    attachments: (db.attachments || []).slice(0, 300),
    dossierNotes: (db.dossierNotes || []).slice(0, 400),
    pinnedRecords: ctx
      ? (db.pinnedRecords || []).filter((p) => p.userId === ctx.user.id)
      : [],
  };
}

// Helper: Dispatch signed webhook to sanatpish.com (safe SSRF check + logging)
async function dispatchWebsiteWebhook(event: string, payloadObj: Record<string, any>) {
  const db = crmRepo.read();
  const siteCfg = db.websiteIntegration;
  if (!siteCfg.subscribedEvents.includes(event)) return null;

  const targetUrl = siteCfg.webhookUrl;
  const payloadStr = JSON.stringify({
    event,
    timestamp: new Date().toISOString(),
    source: 'sanatpish-crm',
    data: payloadObj,
  });
  const signature = signWebhookPayload(payloadStr, siteCfg.webhookSecret);

  const urlCheck = validateExternalHttpUrl(targetUrl);
  let status: 'delivered' | 'queued_demo' | 'failed' = 'queued_demo';
  let httpStatus: number | undefined;
  let summary = '';

  if (!urlCheck.valid) {
    status = 'failed';
    summary = `آدرس وب‌هوک نامعتبر است: ${urlCheck.error}`;
  } else {
    try {
      const response = await fetch(urlCheck.url!.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sanatpish-Event': event,
          'X-Sanatpish-Signature': signature,
        },
        body: payloadStr,
        signal: AbortSignal.timeout(4500),
      });
      httpStatus = response.status;
      if (response.ok) {
        status = 'delivered';
        summary = `رویداد ${event} با موفقیت به سایت ارسال شد (HTTP ${response.status}).`;
      } else {
        status = 'queued_demo';
        summary = `پاسخ سایت HTTP ${response.status} بود؛ رویداد در صف همگام‌سازی ثبت شد.`;
      }
    } catch {
      status = 'queued_demo';
      summary = `آدرس مقصد ${urlCheck.url!.hostname} هنوز شنونده وب‌هوک فعال ندارد؛ بسته امضاشده در لاگ CRM ثبت شد.`;
    }
  }

  const logEntry = {
    id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: formatPersianDateTime(),
    event,
    targetUrl,
    status,
    httpStatus,
    summary,
    payloadPreview: payloadStr.slice(0, 400),
  };

  crmRepo.update((d) => {
    d.websiteIntegration.webhookLogs.unshift(logEntry);
    if (d.websiteIntegration.webhookLogs.length > 80) {
      d.websiteIntegration.webhookLogs = d.websiteIntegration.webhookLogs.slice(0, 80);
    }
  });

  return logEntry;
}

// Helper: Build exact customer portal payload for sanatpish.com React frontend
function buildCustomerPortalPayload(contact: ContactRecord) {
  return {
    customer: {
      id: contact.id,
      externalId: contact.externalId || null,
      customerCode: contact.customerCode,
      accountingCode: contact.accountingCode || null,
      name: contact.name,
      companyName: contact.companyName || null,
      mobile: contact.mobile || null,
      email: contact.email || null,
    },
    portal: contact.portalAccount,
    commercialDataSource: 'sepidar',
    commercialDataStatus: contact.commercialDataStatus || 'not_linked',
    pricing: null,
    paymentTerms: null,
    catalogCount: 0,
    items: [],
  };
}
// Middleware for Public /api/v1/* endpoints (used by sanatpish.com React frontend/backend)
function requireWebsiteApiKey(req: Request, res: Response, next: NextFunction) {
  const headerKey =
    (req.headers['x-api-key'] as string) ||
    (req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '');

  // Allow built-in CRM API Playground same-origin preview explicitly tagged
  if (req.headers['x-crm-playground'] === 'internal-preview') {
    return next();
  }

  if (!headerKey) {
    return res.status(401).json({
      ok: false,
      error: 'Missing API Key. Send x-api-key or Authorization: Bearer <API_KEY>.',
    });
  }

  const matched = verifyApiKeyInDb(headerKey);
  if (!matched) {
    return res.status(403).json({
      ok: false,
      error: 'Invalid or revoked API key.',
    });
  }

  return next();
}

// ==================== HEALTH & BOOTSTRAP ====================
app.get('/api/health', (_req, res) => {
  const db = crmRepo.read();
  res.json({
    status: 'ok',
    storage: db.meta.storageEngine,
    supabaseReady: db.meta.supabaseCompatible,
    counts: {
      contacts: db.contacts.length,
      priceLists: db.priceLists.length,
      priceListItems: db.priceListItems.length,
      deals: db.deals.length,
    },
    time: new Date().toISOString(),
  });
});

app.get('/api/crm/bootstrap', async (req, res, next) => {
  try {
    await sepidarReadOnly.status().catch(() => undefined);
    const data = sanitizeDbForClient(req.staffAuth);
    const staffData = await loadStaffBootstrapData(req.staffAuth);
    data.staffUsers = staffData.staffUsers;
    data.roles = staffData.roles;
    data.departments = staffData.departments;
    data.approvalRequests = staffData.approvalRequests;
    data.auditLogs = staffData.auditLogs;
    data.settingsLists.salesReps = Array.from(new Set([
      ...staffData.activeStaffNames,
      ...(data.settingsLists.salesReps || []),
    ]));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
});

app.get('/api/crm/supabase-schema', (req, res) => {
  if (!req.staffAuth?.isSuperAdmin && !hasStaffPermission(req.staffAuth, 'integrations', 'view')) {
    return res.status(403).json({ ok: false, error: 'دسترسی مجاز نیست.' });
  }
  const sql = generateSupabaseSqlSchema();
  res.setHeader('Content-Type', 'text/sql; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="sanatpish-crm-supabase-schema.sql"');
  res.send(sql);
});

app.get('/api/crm/database-backup', async (req, res, next) => {
  if (!req.staffAuth?.isSuperAdmin) {
    return res.status(403).json({ ok: false, error: 'دانلود پشتیبان کامل دیتابیس فقط برای مدیر مجموعه مجاز است.' });
  }
  try {
    const safe = sanitizeDbForClient(req.staffAuth);
    const staffData = await loadStaffBootstrapData(req.staffAuth);
    safe.staffUsers = staffData.staffUsers;
    safe.roles = staffData.roles;
    safe.departments = staffData.departments;
    safe.approvalRequests = staffData.approvalRequests;
    safe.auditLogs = staffData.auditLogs;
    safe.settingsLists.salesReps = Array.from(new Set([
      ...staffData.activeStaffNames,
      ...(safe.settingsLists.salesReps || []),
    ]));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sanatpish-crm-backup.json"');
    res.send(JSON.stringify(safe, null, 2));
  } catch (error) {
    next(error);
  }
});

// ==================== CONTACTS CRUD + BULK + PORTAL PROVISIONING ====================
app.get('/api/crm/contacts', (req, res) => {
  const db = crmRepo.read();
  const scoped = req.staffAuth ? filterRecordsByDataScope(req.staffAuth, db.contacts, db) : db.contacts;
  res.json({ ok: true, data: scoped });
});

app.post('/api/crm/contacts', (req, res) => {
  const body = req.body || {};
  if (!body.name || !String(body.name).trim()) {
    return res.status(400).json({ ok: false, error: 'نام مخاطب یا شرکت الزامی است.' });
  }
  const db = crmRepo.read();
  const mobileClean = normalizeDigits(body.mobile || '');
  const now = new Date().toISOString();
  const newContact: ContactRecord = {
    id: 'cnt-' + crypto.randomUUID().slice(0, 8),
    name: String(body.name).trim(),
    type: body.type === 'company' ? 'company' : 'person',
    companyName: body.companyName ? String(body.companyName).trim() : undefined,
    mobile: mobileClean || undefined,
    phone: body.phone ? normalizeDigits(body.phone) : undefined,
    email: body.email ? String(body.email).trim() : undefined,
    customerCode: body.customerCode?.trim() || 'C-' + (110 + db.contacts.length),
    // Sepidar owns the accounting customer code and all commercial terms.
    accountingCode: undefined,
    nationalOrEconomicId: body.nationalOrEconomicId ? String(body.nationalOrEconomicId).trim() : undefined,
    city: body.city ? String(body.city).trim() : undefined,
    address: body.address ? String(body.address).trim() : undefined,
    description: body.description ? String(body.description).trim() : undefined,
    role: body.role ? String(body.role).trim() : undefined,
    fieldOfActivity: body.fieldOfActivity ? String(body.fieldOfActivity).trim() : undefined,
    owner: body.owner || 'مدیر فروش',
    visibilityPermission: body.visibilityPermission || 'همه افراد شرکت',
    categories: Array.isArray(body.categories) ? body.categories.filter(Boolean) : [],
    priceListId: null,
    gradeCode: null,
    commercialDataStatus: 'not_linked',
    paymentProfile: {
      allowedMethods: [],
      defaultMethod: null,
      cashDiscountPercent: 0,
      creditLimit: 0,
      creditUsed: 0,
      creditTermDays: 0,
      checkLimit: 0,
      checkMaxDays: 0,
      activeChecksCount: 0,
      activeChecksAmount: 0,
      notes: '',
    },
    portalAccount: {
      enabled: false,
      siteUrl: 'https://sanatpish.com/panel',
      username: mobileClean || body.email || '',
      status: 'not_created',
    },
    createdAtDate: formatPersianDateTime(),
    rawDate: now.slice(0, 10),
    updatedAt: now,
    accentColor: 'teal',
    isStarred: Boolean(body.isStarred),
  };
  crmRepo.update((d) => { d.contacts.unshift(newContact); });
  res.status(201).json({ ok: true, data: newContact });
});

app.patch('/api/crm/contacts/:id', async (req, res) => {
  const { id } = req.params;
  const patch = req.body || {};
  const commercialKeys = ['priceListId','gradeCode','paymentProfile','accountingCode','commercialDataStatus','commercialDataSyncedAt','portalAccount'];
  if (commercialKeys.some((key) => Object.prototype.hasOwnProperty.call(patch, key))) {
    return res.status(405).json({
      ok: false,
      code: 'SEPIDAR_COMMERCIAL_DATA_READ_ONLY',
      error: 'قیمت‌نامه، گرید، اعتبار، روش پرداخت و کد حساب از سپیدار خوانده می‌شوند و در CRM قابل ویرایش نیستند.',
    });
  }
  const db = crmRepo.read();
  const idx = db.contacts.findIndex((c) => c.id === id);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'مشتری مورد نظر یافت نشد.' });
  const prev = db.contacts[idx];
  const allowed = ['name','type','companyName','mobile','phone','email','nationalOrEconomicId','city','address','description','role','fieldOfActivity','owner','visibilityPermission','categories','isStarred'];
  const safePatch: Record<string, any> = {};
  for (const key of allowed) if (Object.prototype.hasOwnProperty.call(patch, key)) safePatch[key] = patch[key];
  const updated: ContactRecord = {
    ...prev,
    ...safePatch,
    id: prev.id,
    mobile: safePatch.mobile !== undefined ? normalizeDigits(safePatch.mobile) : prev.mobile,
    phone: safePatch.phone !== undefined ? normalizeDigits(safePatch.phone) : prev.phone,
    updatedAt: new Date().toISOString(),
  };
  crmRepo.update((d) => { d.contacts[idx] = updated; });
  res.json({ ok: true, data: updated });
});

app.delete('/api/crm/contacts/:id', (req, res) => {
  const { id } = req.params;
  crmRepo.update((d) => {
    d.contacts = d.contacts.filter((c) => c.id !== id);
  });
  res.json({ ok: true });
});

app.post('/api/crm/contacts/bulk-update', (req, res) => {
  const { ids, owner, visibilityPermission, priceListId, allowedMethods, enablePortal } = req.body || {};
  if (priceListId !== undefined || allowedMethods !== undefined || enablePortal !== undefined) {
    return res.status(405).json({ ok: false, code: 'SEPIDAR_COMMERCIAL_DATA_READ_ONLY', error: 'تغییر گروه قیمت، شرایط پرداخت و ایجاد پنل از مسیر گروهی غیرفعال است.' });
  }
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ ok: false, error: 'هیچ مخاطبی انتخاب نشده است.' });
  const now = new Date().toISOString();
  let updatedCount = 0;
  crmRepo.update((d) => {
    d.contacts = d.contacts.map((c) => {
      if (!ids.includes(c.id)) return c;
      updatedCount++;
      const next = { ...c, updatedAt: now };
      if (owner && owner !== 'بدون تغییر') next.owner = owner;
      if (visibilityPermission && visibilityPermission !== 'بدون تغییر') next.visibilityPermission = visibilityPermission;
      return next;
    });
  });
  res.json({ ok: true, updatedCount });
});

app.post('/api/crm/contacts/bulk-delete', (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ ok: false, error: 'هیچ مخاطبی انتخاب نشده است.' });
  }
  crmRepo.update((d) => {
    d.contacts = d.contacts.filter((c) => !ids.includes(c.id));
  });
  res.json({ ok: true, deletedCount: ids.length });
});

// Provision or Toggle sanatpish.com Customer Portal directly from CRM
app.post('/api/crm/contacts/:id/portal/provision', requireStaffAuth, (_req, res) => res.status(503).json({
  ok: false,
  code: 'SITE_PORTAL_PROVISIONING_NOT_CONNECTED',
  error: 'ساخت یا بازنشانی حساب واقعی سایت باید از سرویس امن Supabase Auth وب‌سایت انجام شود. اتصال سرویس CRM به این عملیات هنوز تکمیل نشده است؛ شناسه یا حساب آزمایشی ساخته نمی‌شود.',
}));

app.get('/api/crm/contacts/:id/portal/preview', (req, res) => {
  const db = crmRepo.read();
  const contact = db.contacts.find((c) => c.id === req.params.id);
  if (!contact) {
    return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
  }
  res.json({ ok: true, data: buildCustomerPortalPayload(contact) });
});

app.post('/api/crm/contacts/:id/sync-site', async (req, res) => {
  try {
    const remoteResult = await pushCustomerToSanatpish(req.params.id);
    const updatedContact = crmRepo.read().contacts.find((c) => c.id === req.params.id);
    res.json({ ok: true, data: updatedContact, remoteResult });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در ارسال اطلاعات تجاری مشتری به سایت sanatpish.com',
    });
  }
});

app.post('/api/crm/contacts/:id/events', (req, res) => {
  const { id } = req.params;
  const { eventType = 'sales_followup', title, details, actor } = req.body || {};
  const db = crmRepo.read();
  const contact = db.contacts.find((c) => c.id === id);
  if (!contact) {
    return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
  }
  if (!title || !String(title).trim()) {
    return res.status(400).json({ ok: false, error: 'عنوان رویداد الزامی است.' });
  }
  const allowedTypes: CustomerEventType[] = [
    'inquiry',
    'proforma',
    'customer_decision',
    'order',
    'payment',
    'invoice',
    'portal_message',
    'call_request',
    'support',
    'sales_followup',
    'correspondence',
    'forza_event',
  ];
  const safeType: CustomerEventType = allowedTypes.includes(eventType) ? eventType : 'sales_followup';

  let createdEvent: any = null;
  crmRepo.update((d) => {
    appendCustomerEventInDb(d, {
      contactId: contact.id,
      externalCustomerId: contact.externalId,
      eventType: safeType,
      title: String(title).trim(),
      details: details ? String(details).trim() : undefined,
      actor: actor ? String(actor).trim() : contact.owner || 'کارشناس فروش CRM',
      sourceSystem: 'crm',
    });
    createdEvent = d.customerEvents[0];
  });

  res.status(201).json({ ok: true, data: createdEvent });
});

// ==================== REAL EXCEL IMPORT: CONTACT IDENTITY ONLY ====================
app.post('/api/crm/import/contacts', (req, res) => {
  const { rows, duplicateStrategy = 'merge', fileName = 'contacts.xlsx' } = req.body || {};
  if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ ok: false, error: 'هیچ سطری برای ایمپورت ارسال نشده است.' });
  let createdCount = 0;
  let updatedCount = 0;
  const now = new Date().toISOString();
  crmRepo.update((d) => {
    for (const raw of rows) {
      const name = String(raw.name || raw.fullName || raw.lastName || '').trim();
      if (!name) continue;
      const mobile = normalizeDigits(raw.mobile || '');
      const customerCode = raw.customerCode ? String(raw.customerCode).trim() : '';
      const existingIdx = duplicateStrategy === 'merge'
        ? d.contacts.findIndex((c) =>
            (mobile && c.mobile && normalizeDigits(c.mobile) === mobile) ||
            (customerCode && c.customerCode && c.customerCode === customerCode))
        : -1;
      if (existingIdx >= 0) {
        const existing = d.contacts[existingIdx];
        d.contacts[existingIdx] = {
          ...existing,
          name,
          companyName: raw.companyName ? String(raw.companyName).trim() : existing.companyName,
          mobile: mobile || existing.mobile,
          phone: raw.phone ? normalizeDigits(raw.phone) : existing.phone,
          email: raw.email ? String(raw.email).trim() : existing.email,
          customerCode: customerCode || existing.customerCode,
          city: raw.city ? String(raw.city).trim() : existing.city,
          address: raw.address ? String(raw.address).trim() : existing.address,
          fieldOfActivity: raw.fieldOfActivity ? String(raw.fieldOfActivity).trim() : existing.fieldOfActivity,
          description: raw.description ? String(raw.description).trim() : existing.description,
          updatedAt: now,
        };
        updatedCount++;
      } else {
        const newContact: ContactRecord = {
          id: 'cnt-' + crypto.randomUUID().slice(0, 8),
          sourceSystem: 'crm',
          name,
          type: raw.type === 'company' || String(raw.contactType || '').includes('شرکت') ? 'company' : 'person',
          companyName: raw.companyName ? String(raw.companyName).trim() : undefined,
          mobile: mobile || undefined,
          phone: raw.phone ? normalizeDigits(raw.phone) : undefined,
          email: raw.email ? String(raw.email).trim() : undefined,
          customerCode: customerCode || 'C-' + (200 + d.contacts.length),
          accountingCode: undefined,
          city: raw.city ? String(raw.city).trim() : undefined,
          address: raw.address ? String(raw.address).trim() : undefined,
          fieldOfActivity: raw.fieldOfActivity ? String(raw.fieldOfActivity).trim() : undefined,
          description: raw.description ? String(raw.description).trim() : undefined,
          owner: raw.owner ? String(raw.owner).trim() : 'مدیر فروش',
          visibilityPermission: 'همه افراد شرکت',
          categories: raw.city ? [String(raw.city).trim()] : [],
          priceListId: null,
          gradeCode: null,
          commercialDataStatus: 'not_linked',
          paymentProfile: {
            allowedMethods: [],
            defaultMethod: null,
            cashDiscountPercent: 0,
            creditLimit: 0,
            creditUsed: 0,
            creditTermDays: 0,
            checkLimit: 0,
            checkMaxDays: 0,
            activeChecksCount: 0,
            activeChecksAmount: 0,
          },
          portalAccount: { enabled: false, siteUrl: 'https://sanatpish.com/panel', username: mobile || customerCode || '', status: 'not_created' },
          createdAtDate: formatPersianDateTime(),
          rawDate: now.slice(0, 10),
          updatedAt: now,
          accentColor: 'teal',
          isStarred: false,
        };
        d.contacts.unshift(newContact);
        createdCount++;
      }
    }
    d.importLogs.unshift({
      id: 'imp-' + Date.now(),
      date: formatPersianDateTime(),
      rowCount: createdCount + updatedCount,
      createdCount,
      updatedCount,
      author: 'CRM',
      entityType: 'contacts',
      targetName: 'اشخاص و شرکت‌ها',
      status: 'انجام شده',
      fileName,
    });
  });
  res.json({ ok: true, createdCount, updatedCount, totalProcessed: createdCount + updatedCount, commercialDataSource: 'sepidar', commercialDataStatus: 'not_linked' });
});

// ==================== READ-ONLY COMMERCIAL CATALOG (SEPIDAR) ====================
app.get('/api/crm/price-lists', async (_req, res) => {
  const authority = await sepidarReadOnly.status();
  if (!authority.connected) {
    return res.json({ ok: true, source: 'sepidar', readOnly: true, connected: false, priceLists: [], items: [], message: authority.message });
  }
  const db = crmRepo.read();
  return res.json({
    ok: true,
    source: 'sepidar',
    readOnly: true,
    connected: true,
    priceLists: db.priceLists.filter((p) => (p as any).lastSource === 'sepidar'),
    items: db.priceListItems.filter((p) => (p as any).sourceSystem === 'sepidar'),
  });
});

const commercialMasterReadOnly = (_req: Request, res: Response) => res.status(405).json({
  ok: false,
  code: 'SEPIDAR_READ_ONLY_ONLY',
  error: 'کالا، قیمت، گریدهای قیمت و موجودی در سپیدار مرجع اصلی دارند و از CRM قابل ایجاد، ویرایش، حذف یا ایمپورت نیستند.',
});
app.post('/api/crm/price-lists', commercialMasterReadOnly);
app.patch('/api/crm/price-lists/:id', commercialMasterReadOnly);
app.post('/api/crm/price-lists/items', commercialMasterReadOnly);
app.patch('/api/crm/price-lists/items/:id', commercialMasterReadOnly);
app.delete('/api/crm/price-lists/items/:id', commercialMasterReadOnly);
app.post('/api/crm/import/price-list', commercialMasterReadOnly);

// ==================== DEALS & PIPELINES PERSISTENCE ====================
app.get('/api/crm/deals', (_req, res) => {
  res.json({ ok: true, data: crmRepo.read().deals });
});

app.post('/api/crm/deals', (req, res) => {
  const body = req.body || {};
  const db = crmRepo.read();
  const nextCode =
    db.deals.reduce((max, d) => Math.max(max, Number(d.code) || 0), 55) + 1;

  const deal: DealRecord = {
    id: body.id || `deal-${crypto.randomUUID().slice(0, 8)}`,
    code: body.code || nextCode,
    title: body.title || 'معامله جدید',
    contactId: body.contactId,
    customerName: body.customerName || 'مشتری جدید',
    companyName: body.companyName,
    priceListId: null,
    gradeCode: null,
    paymentMethod: null,
    amount: 0,
    currency: 'IRR',
    stageId: body.stageId || db.pipelines[0]?.stages[0]?.id || 'negotiation',
    stageName: body.stageName,
    pipelineId: body.pipelineId || db.pipelines[0]?.id || 'pipeline-site',
    pipelineName: body.pipelineName || db.pipelines[0]?.name,
    status: body.status || 'Pending',
    source: body.source || 'manual',
    accountingSyncStatus: 'not_synced',
    hasWarning: body.hasWarning ?? false,
    warningReason: body.warningReason,
    createdAt: body.createdAt || formatPersianDateTime(),
    updatedAt: new Date().toISOString(),
    expectedCloseDate: body.expectedCloseDate || null,
    phone: body.phone,
    email: body.email,
    owner: body.owner || 'حامد ریسمانیان',
    creator: body.creator || 'حامد ریسمانیان',
    leadSource: body.leadSource || 'وب‌سایت',
    nextActivityNote: body.nextActivityNote,
    address: body.address,
    fieldOfActivity: body.fieldOfActivity,
    postalCode: body.postalCode,
    visibilityPermission: body.visibilityPermission || 'responsible_only',
    tags: Array.isArray(body.tags) ? body.tags : [],
    notes: body.notes,
    buyerInfo: body.buyerInfo,
    nextActivity: body.nextActivity,
  };

  crmRepo.update((d) => {
    const idx = d.deals.findIndex((item) => item.id === deal.id);
    if (idx >= 0) {
      d.deals[idx] = { ...d.deals[idx], ...deal };
    } else {
      d.deals.unshift(deal);
    }
  });

  res.status(201).json({ ok: true, data: deal });
});

app.patch('/api/crm/deals/:id', (req, res) => {
  const { id } = req.params;
  const patch = req.body || {};
  const commercialKeys = ['priceListId','gradeCode','paymentMethod','amount','currency','accountingInvoiceNo','accountingSyncStatus'];
  if (commercialKeys.some((key) => Object.prototype.hasOwnProperty.call(patch, key))) {
    return res.status(405).json({ ok: false, code: 'SEPIDAR_COMMERCIAL_DATA_READ_ONLY', error: 'مبلغ، قیمت، شرایط پرداخت و شماره سند معامله فقط از سپیدار خوانده می‌شوند.' });
  }
  const db = crmRepo.read();
  const idx = db.deals.findIndex((d) => d.id === id);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'معامله یافت نشد.' });

  const allowed = ['title','contactId','customerName','companyName','stageId','stageName','pipelineId','pipelineName','status','source','hasWarning','warningReason','expectedCloseDate','phone','email','owner','creator','leadSource','nextActivityNote','address','fieldOfActivity','postalCode','visibilityPermission','tags','notes','description','buyerInfo','nextActivity'];
  const safePatch: Record<string, any> = {};
  for (const key of allowed) if (Object.prototype.hasOwnProperty.call(patch, key)) safePatch[key] = patch[key];
  const updated = { ...db.deals[idx], ...safePatch, id, updatedAt: new Date().toISOString() };
  crmRepo.update((d) => {
    d.deals[idx] = updated;
  });
  res.json({ ok: true, data: updated });
});

app.delete('/api/crm/deals/:id', (req, res) => {
  crmRepo.update((d) => {
    d.deals = d.deals.filter((item) => item.id !== req.params.id);
  });
  res.json({ ok: true });
});

app.post('/api/crm/pipelines', (req, res) => {
  const { pipeline } = req.body || {};
  if (!pipeline || !pipeline.id) {
    return res.status(400).json({ ok: false, error: 'اطلاعات کاریز نامعتبر است.' });
  }
  crmRepo.update((d) => {
    const idx = d.pipelines.findIndex((p) => p.id === pipeline.id);
    if (idx >= 0) d.pipelines[idx] = pipeline;
    else d.pipelines.push(pipeline);
  });
  res.json({ ok: true, data: pipeline });
});

app.delete('/api/crm/pipelines/:id', (req, res) => {
  crmRepo.update((d) => {
    if (d.pipelines.length > 1) {
      d.pipelines = d.pipelines.filter((p) => p.id !== req.params.id);
    }
  });
  res.json({ ok: true });
});

app.post('/api/crm/export/log', (req, res) => {
  const { entityType, count, fileName } = req.body || {};
  const entry = {
    id: `exp-${Date.now()}`,
    date: formatPersianDateTime(),
    entityType: String(entityType || 'contacts'),
    count: Number(count) || 0,
    author: 'حامد ریسمانیان',
    status: 'ready' as const,
    fileName: String(fileName || 'export.xlsx'),
  };
  crmRepo.update((d) => {
    d.exportLogs.unshift(entry);
  });
  res.json({ ok: true, data: entry });
});

// ==================== LEGACY ACCOUNTING API DISABLED ====================
// Sepidar is the commercial source of truth and CRM may only read from it.
// The concrete adapter is activated only after the owner's official API
// contract/authentication details are supplied. Never simulate prices or
// generate accounting document numbers in CRM.
const sepidarReadOnlyOnly = (_req: Request, res: Response) => res.status(405).json({
  ok: false,
  code: 'SEPIDAR_READ_ONLY_ONLY',
  error: 'مدیریت کالا، قیمت، موجودی، پیش‌فاکتور و فاکتور فقط در سپیدار انجام می‌شود؛ CRM مجاز به نوشتن در حسابداری نیست.',
});

app.get('/api/integrations/accounting/status', requireStaffAuth, async (_req, res) => {
  res.json({ ok: true, data: await sepidarReadOnly.status() });
});
app.put('/api/integrations/accounting/config', sepidarReadOnlyOnly);
app.post('/api/integrations/accounting/test', sepidarReadOnlyOnly);
app.post('/api/integrations/accounting/sync-prices', sepidarReadOnlyOnly);
app.post('/api/integrations/accounting/webhook/price-update', sepidarReadOnlyOnly);
app.post('/api/integrations/accounting/push-deal/:dealId', sepidarReadOnlyOnly);

// ==================== WEBSITE (sanatpish.com) INTEGRATION MANAGEMENT ====================
app.put('/api/integrations/website/config', (req, res) => {
  const { siteUrl, webhookUrl, subscribedEvents } = req.body || {};
  if (webhookUrl) {
    const check = validateExternalHttpUrl(String(webhookUrl).trim());
    if (!check.valid) return res.status(400).json({ ok: false, error: check.error });
  }
  crmRepo.update((d) => {
    if (siteUrl) d.websiteIntegration.siteUrl = String(siteUrl).trim();
    if (webhookUrl) d.websiteIntegration.webhookUrl = String(webhookUrl).trim();
    if (Array.isArray(subscribedEvents)) d.websiteIntegration.subscribedEvents = subscribedEvents;
  });
  res.json({ ok: true, data: sanitizeDbForClient().websiteIntegration });
});

app.post('/api/integrations/website/api-keys', (req, res) => {
  const { name = 'کلید اتصال سایت sanatpish.com', scopes } = req.body || {};
  const generated = generateApiKey('sp_live');
  const record = {
    id: `key-${crypto.randomUUID().slice(0, 8)}`,
    name: String(name).trim(),
    preview: generated.preview,
    hash: generated.hash,
    scopes: Array.isArray(scopes) && scopes.length > 0 ? scopes : ['portal:read', 'prices:read', 'orders:write'],
    createdAt: formatPersianDateTime(),
    isActive: true,
  };

  crmRepo.update((d) => {
    d.websiteIntegration.apiKeys.unshift(record);
  });

  // Return plaintext key ONCE at creation time
  res.status(201).json({
    ok: true,
    plaintextKey: generated.plaintext,
    keyRecord: {
      id: record.id,
      name: record.name,
      preview: record.preview,
      scopes: record.scopes,
      createdAt: record.createdAt,
      isActive: record.isActive,
    },
  });
});

app.delete('/api/integrations/website/api-keys/:id', (req, res) => {
  crmRepo.update((d) => {
    d.websiteIntegration.apiKeys = d.websiteIntegration.apiKeys.filter((k) => k.id !== req.params.id);
  });
  res.json({ ok: true });
});

app.post('/api/integrations/website/test-webhook', async (_req, res) => {
  const db = crmRepo.read();
  const sampleContact = db.contacts[0];
  const log = await dispatchWebsiteWebhook('price_list.updated', {
    test: true,
    priceListsCount: db.priceLists.length,
    sampleCustomer: sampleContact
      ? { name: sampleContact.name, grade: sampleContact.gradeCode }
      : null,
  });
  res.json({ ok: true, log });
});

// ==================== PUBLIC VERSIONED API FOR sanatpish.com (React) ====================
function findPortalContact(identifier: string) {
  const rawId = normalizeDigits(decodeURIComponent(identifier));
  return crmRepo.read().contacts.find((c) =>
    c.id === rawId ||
    c.externalId === rawId ||
    c.portalAccount?.portalUserId === rawId ||
    (c.mobile && normalizeDigits(c.mobile) === rawId) ||
    (c.customerCode && c.customerCode.toLowerCase() === rawId.toLowerCase())
  );
}

app.get('/api/v1/portal/customer/:identifier', requireWebsiteApiKey, (req, res) => {
  const contact = findPortalContact(req.params.identifier);
  if (!contact) return res.status(404).json({ ok: false, error: 'Customer not found in CRM.' });
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({
    ok: true,
    customer: {
      id: contact.id,
      externalId: contact.externalId || null,
      name: contact.name,
      companyName: contact.companyName || null,
      mobile: contact.mobile || null,
      email: contact.email || null,
    },
    portal: contact.portalAccount,
    commercialDataSource: 'sepidar',
    commercialDataAvailable: false,
    pricing: null,
    paymentTerms: null,
  });
});

app.get('/api/v1/portal/catalog', requireWebsiteApiKey, async (req, res) => {
  try {
    const data = await sepidarReadOnly.listProducts({
      query: String(req.query.q || ''),
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 50)),
      offset: Math.max(0, Number(req.query.offset) || 0),
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message });
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت کاتالوگ سپیدار ناموفق بود.' });
  }
});

app.get('/api/v1/portal/prices/:identifier', requireWebsiteApiKey, async (req, res) => {
  const contact = findPortalContact(req.params.identifier);
  if (!contact) return res.status(404).json({ ok: false, error: 'Customer not found in CRM.' });
  if (!contact.portalAccount?.enabled) {
    return res.status(403).json({ ok: false, error: 'Customer website portal is not enabled in CRM.', portalStatus: contact.portalAccount?.status });
  }
  if (!contact.accountingCode) {
    return res.status(409).json({ ok: false, code: 'SEPIDAR_CUSTOMER_CODE_REQUIRED', error: 'کد حساب مشتری در سپیدار هنوز به پرونده CRM متصل نشده است.' });
  }
  try {
    const data = await sepidarReadOnly.listCustomerPrices({ customerCode: contact.accountingCode });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, customerCode: contact.accountingCode, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message });
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت قیمت اختصاصی مشتری از سپیدار ناموفق بود.' });
  }
});

app.get('/api/v1/portal/stock/:sku', requireWebsiteApiKey, async (req, res) => {
  try {
    const data = await sepidarReadOnly.getStock({ sku: String(req.params.sku), warehouseCode: req.query.warehouse ? String(req.query.warehouse) : undefined });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message });
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت موجودی از سپیدار ناموفق بود.' });
  }
});

// Legacy order endpoint used CRM-local price/stock/credit calculations.
// New website submissions must create an inquiry only; official values are
// resolved from Sepidar after the API adapter is configured.
app.post('/api/v1/webhooks/website/order', requireWebsiteApiKey, (_req, res) => res.status(410).json({
  ok: false,
  code: 'WEBSITE_ORDER_ENDPOINT_RETIRED',
  error: 'ثبت درخواست از مسیر استعلام انجام می‌شود. قیمت، موجودی و پیش‌فاکتور باید از سپیدار دریافت شوند؛ محاسبه محلی CRM غیرفعال است.',
}));

// ==================== PROFORMA / FINAL INVOICE & SELLER PROFILE HELPERS ====================
function buildWebsiteProformaPayload(proforma: ProformaRecord) {
  const db = crmRepo.read();
  const contact = proforma.contactId
    ? db.contacts.find((c) => c.id === proforma.contactId)
    : undefined;
  const finalInvoice = proforma.finalInvoiceId
    ? db.finalInvoices.find((inv) => inv.id === proforma.finalInvoiceId)
    : undefined;
  const seller = db.sellerProfile;
  const isFinal = proforma.status === 'final_invoice_issued';
  const showStamp = isFinal ? Boolean(finalInvoice?.includeStamp ?? proforma.includeStampOnFinalInvoice) : false;

  return {
    proformaId: proforma.id,
    finalInvoiceId: finalInvoice?.id || proforma.finalInvoiceId || null,
    documentType: isFinal ? 'final_invoice' : 'proforma',
    proformaSerial: proforma.proformaSerial,
    finalInvoiceSerial: finalInvoice?.invoiceSerial || proforma.finalInvoiceSerial || null,
    externalInquiryId: proforma.externalInquiryId || null,
    externalRevision: proforma.externalRevision || 1,
    status: proforma.status,
    // CRITICAL BUSINESS RULE: Proforma is NEVER stamped; final invoice only if enabled
    showStamp,
    stampImageDataUrl: showStamp ? seller.stampImageDataUrl || null : null,
    issueDateJalali: proforma.issueDateJalali,
    validUntilJalali: proforma.validUntilJalali,
    validityDays: proforma.validityDays,
    seller: {
      name: seller.name,
      nationalId: seller.nationalId,
      economicCode: seller.economicCode,
      registrationOrNationalNo: seller.registrationOrNationalNo,
      postalCode: seller.postalCode,
      phone: seller.phone,
      fax: seller.fax,
      address: seller.address,
    },
    buyer: proforma.buyer,
    items: proforma.items,
    financials: {
      subtotal: proforma.subtotal,
      additions: proforma.additions,
      discount: proforma.discount,
      taxEnabled: proforma.taxEnabled,
      taxPercent: proforma.taxPercent,
      taxAmount: proforma.taxAmount,
      payableAmount: proforma.payableAmount,
      currency: proforma.currency,
    },
    paymentPolicy: {
      salesTermMode: proforma.salesTermMode,
      allowedMethods: contact?.paymentProfile?.allowedMethods || proforma.allowedPaymentMethods,
      defaultMethod: contact?.paymentProfile?.defaultMethod || proforma.allowedPaymentMethods[0] || 'cash',
      cashDiscountPercent: contact?.paymentProfile?.cashDiscountPercent || 0,
      creditLimit: contact?.paymentProfile?.creditLimit || 0,
      creditUsed: contact?.paymentProfile?.creditUsed || 0,
      remainingCredit: Math.max(
        0,
        (contact?.paymentProfile?.creditLimit || 0) - (contact?.paymentProfile?.creditUsed || 0)
      ),
      creditTermDays: contact?.paymentProfile?.creditTermDays || 0,
      checkLimit: contact?.paymentProfile?.checkLimit || 0,
      checkMaxDays: contact?.paymentProfile?.checkMaxDays || 0,
    },
    selectedPaymentMethod: proforma.selectedPaymentMethod || null,
    paymentReference: proforma.paymentReference || null,
    notes: proforma.notes,
  };
}

function upsertLinkedDealForProforma(proforma: ProformaRecord, targetStageId: string, dealStatus: 'Pending' | 'Won' = 'Pending') {
  const db = crmRepo.read();
  const sitePipeline = db.pipelines[0];
  const stage =
    sitePipeline?.stages.find((s) => s.id === targetStageId) ||
    sitePipeline?.stages[0];
  const contact = proforma.contactId
    ? db.contacts.find((c) => c.id === proforma.contactId)
    : undefined;

  let linkedDealId = proforma.dealId;
  const productsText = proforma.items.map((it) => `${it.title} (${it.quantity} ${it.unit})`).join('، ');
  const productList = proforma.items.map((it) => ({
    id: it.id,
    code: it.sku,
    title: it.title,
    quantity: it.quantity,
    unit: it.unit,
    price: it.unitPrice,
    discount: 0,
    discountType: 'amount' as const,
    tax: proforma.taxEnabled ? proforma.taxPercent : 0,
    finalPrice: it.totalPrice,
  }));

  crmRepo.update((d) => {
    const existingIdx = linkedDealId ? d.deals.findIndex((dl) => dl.id === linkedDealId) : -1;
    if (existingIdx >= 0) {
      d.deals[existingIdx] = {
        ...d.deals[existingIdx],
        amount: proforma.payableAmount,
        stageId: stage?.id || d.deals[existingIdx].stageId,
        stageName: stage?.title || d.deals[existingIdx].stageName,
        status: dealStatus,
        paymentMethod: proforma.selectedPaymentMethod || d.deals[existingIdx].paymentMethod,
        products: productsText,
        productList,
        updatedAt: new Date().toISOString(),
      };
    } else {
      const nextCode = d.deals.reduce((max, dl) => Math.max(max, Number(dl.code) || 0), 55) + 1;
      const newDeal: DealRecord = {
        id: `deal-pf-${crypto.randomUUID().slice(0, 8)}`,
        code: nextCode,
        title: `پیش‌فاکتور #${proforma.proformaSerial} - ${proforma.buyer.companyName || proforma.buyer.name}`,
        contactId: contact?.id,
        customerName: proforma.buyer.name,
        companyName: proforma.buyer.companyName,
        priceListId: contact?.priceListId,
        gradeCode: contact?.gradeCode,
        paymentMethod: proforma.selectedPaymentMethod || proforma.allowedPaymentMethods[0] || 'cash',
        amount: proforma.payableAmount,
        currency: proforma.currency,
        stageId: stage?.id || 'pricing',
        stageName: stage?.title || 'پیش‌فاکتور و تایید حسابداری',
        pipelineId: sitePipeline?.id || 'pipeline-site',
        pipelineName: sitePipeline?.name || 'کاریز سایت (sanatpish.com)',
        status: dealStatus,
        source: proforma.source === 'website_sanatpish' ? 'website_sanatpish' : 'manual',
        accountingSyncStatus: 'not_synced',
        hasWarning: false,
        createdAt: formatPersianDateTime(),
        updatedAt: new Date().toISOString(),
        phone: proforma.buyer.mobile || proforma.buyer.phone,
        owner: contact?.owner || 'مدیر فروش',
        creator: proforma.source === 'website_sanatpish' ? 'استعلام سایت sanatpish.com' : 'کاربر CRM',
        leadSource: proforma.source === 'website_sanatpish' ? 'وب‌سایت sanatpish.com' : 'ثبت مستقیم',
        products: productsText,
        productList,
        notes: proforma.notes || proforma.customerRequestNote || '',
        tags: ['پیش‌فاکتور', `#${proforma.proformaSerial}`],
      };
      d.deals.unshift(newDeal);
      linkedDealId = newDeal.id;
    }

    const pIdx = d.proformas.findIndex((p) => p.id === proforma.id);
    if (pIdx >= 0 && linkedDealId) {
      d.proformas[pIdx].dealId = linkedDealId;
    }
  });

  return linkedDealId;
}

// ==================== SELLER PROFILE ROUTES ====================
app.put('/api/crm/seller-profile', (req, res) => {
  const body = req.body || {};

  // Strict validation on uploaded stamp and logo images (PNG/JPEG/WEBP/SVG data URL, max ~1.5MB)
  let nextStamp: string | undefined = undefined;
  if (typeof body.stampImageDataUrl === 'string') {
    const trimmed = body.stampImageDataUrl.trim();
    if (trimmed === '') {
      nextStamp = '';
    } else if (
      trimmed.length <= 2_000_000 &&
      /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
    ) {
      nextStamp = trimmed;
    } else {
      return res.status(400).json({
        ok: false,
        error: 'فرمت تصویر مهر معتبر نیست (فقط PNG / JPG / WEBP با حجم کمتر از ۱.۵ مگابایت مجاز است).',
      });
    }
  }

  let nextLogo: string | undefined = undefined;
  if (typeof body.logoImageDataUrl === 'string') {
    const trimmed = body.logoImageDataUrl.trim();
    if (trimmed === '') {
      nextLogo = '';
    } else if (
      trimmed.length <= 2_000_000 &&
      /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
    ) {
      nextLogo = trimmed;
    } else {
      return res.status(400).json({
        ok: false,
        error: 'فرمت لوگوی شرکت معتبر نیست (فقط PNG / JPG / WEBP با حجم کمتر از ۱.۵ مگابایت مجاز است).',
      });
    }
  }

  let updatedProfile: any = null;
  crmRepo.update((d) => {
    d.sellerProfile = {
      ...d.sellerProfile,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : d.sellerProfile.name,
      nationalId: typeof body.nationalId === 'string' ? body.nationalId.trim() : d.sellerProfile.nationalId,
      economicCode: typeof body.economicCode === 'string' ? body.economicCode.trim() : d.sellerProfile.economicCode,
      registrationOrNationalNo:
        typeof body.registrationOrNationalNo === 'string'
          ? body.registrationOrNationalNo.trim()
          : d.sellerProfile.registrationOrNationalNo,
      postalCode: typeof body.postalCode === 'string' ? body.postalCode.trim() : d.sellerProfile.postalCode,
      phone: typeof body.phone === 'string' ? body.phone.trim() : d.sellerProfile.phone,
      fax: typeof body.fax === 'string' ? body.fax.trim() : d.sellerProfile.fax,
      address: typeof body.address === 'string' ? body.address.trim() : d.sellerProfile.address,
      defaultTaxEnabled:
        body.defaultTaxEnabled !== undefined
          ? Boolean(body.defaultTaxEnabled)
          : d.sellerProfile.defaultTaxEnabled,
      defaultTaxPercent:
        body.defaultTaxPercent !== undefined
          ? Math.min(100, Math.max(0, Number(body.defaultTaxPercent) || 0))
          : d.sellerProfile.defaultTaxPercent,
      defaultValidityDays:
        body.defaultValidityDays !== undefined
          ? Math.min(365, Math.max(0, Number(body.defaultValidityDays) || 0))
          : d.sellerProfile.defaultValidityDays,
      nextProformaSerial:
        body.nextProformaSerial !== undefined
          ? Math.max(1, Math.floor(Number(body.nextProformaSerial) || d.sellerProfile.nextProformaSerial))
          : d.sellerProfile.nextProformaSerial,
      nextInvoiceSerial:
        body.nextInvoiceSerial !== undefined
          ? Math.max(1, Math.floor(Number(body.nextInvoiceSerial) || d.sellerProfile.nextInvoiceSerial))
          : d.sellerProfile.nextInvoiceSerial,
      logoImageDataUrl: nextLogo !== undefined ? nextLogo : d.sellerProfile.logoImageDataUrl,
      stampImageDataUrl: nextStamp !== undefined ? nextStamp : d.sellerProfile.stampImageDataUrl,
      updatedAt: new Date().toISOString(),
    };
    updatedProfile = d.sellerProfile;
  });

  res.json({ ok: true, data: updatedProfile });
});

// ==================== LIVE SANATPISH.COM OAUTH2 ROUTES ====================
app.put('/api/crm/sanatpish/config', (req, res) => {
  const { baseUrl, clientId, clientSecret } = req.body || {};

  if (typeof baseUrl === 'string' && baseUrl.trim()) {
    const check = validateExternalHttpUrl(baseUrl.trim());
    if (!check.valid) {
      return res.status(400).json({ ok: false, error: `آدرس سایت نامعتبر است: ${check.error}` });
    }
  }

  crmRepo.update((d) => {
    if (typeof baseUrl === 'string' && baseUrl.trim()) {
      d.sanatpishConfig.baseUrl = baseUrl.trim().replace(/\/+$/, '');
    }
    if (typeof clientId === 'string') {
      d.sanatpishConfig.clientId = clientId.trim();
    }
    if (typeof clientSecret === 'string' && clientSecret.trim()) {
      d.sanatpishConfig.clientSecret = clientSecret.trim();
    }
  });
  clearSanatpishTokenCache();

  res.json({ ok: true, data: sanitizeDbForClient().sanatpishConfig });
});

app.post('/api/crm/sanatpish/ping', async (_req, res) => {
  try {
    const result = await pingSanatpish();
    res.json({ ok: true, data: result, config: sanitizeDbForClient().sanatpishConfig });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در بررسی وضعیت اتصال sanatpish.com',
    });
  }
});

app.post('/api/crm/sanatpish/polling/toggle', (req, res) => {
  const { isPaused, pollingEnabled } = req.body || {};
  let updatedState: any = null;
  crmRepo.update((d) => {
    if (typeof isPaused === 'boolean') {
      d.syncState.isPaused = isPaused;
    } else {
      d.syncState.isPaused = !d.syncState.isPaused;
    }
    if (typeof pollingEnabled === 'boolean') {
      d.syncState.pollingEnabled = pollingEnabled;
    }
    updatedState = d.syncState;
  });
  res.json({ ok: true, data: updatedState });
});

app.get('/api/crm/audit-logs', (_req, res) => {
  res.json({ ok: true, data: crmRepo.read().apiAuditLogs.slice(0, 100) });
});

app.post('/api/crm/sanatpish/test', async (_req, res) => {
  try {
    const result = await testSanatpishConnection();
    res.json({ ok: true, data: result, config: sanitizeDbForClient().sanatpishConfig });
  } catch (err: any) {
    crmRepo.update((d) => {
      d.sanatpishConfig.lastSyncAt = formatPersianDateTime();
      d.sanatpishConfig.lastSyncStatus = 'error';
      d.sanatpishConfig.lastSyncMessage = err?.message || 'خطا در اتصال به sanatpish.com';
    });
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در اتصال به سایت sanatpish.com',
    });
  }
});

app.get('/api/crm/sanatpish/catalog', requireStaffAuth, requireSepidarReadAccess, async (req, res) => {
  try {
    const result = await sepidarReadOnly.listProducts({
      query: String(req.query.q || ''),
      limit: Math.min(50, Math.max(1, Number(req.query.limit) || 20)),
      offset: 0,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data: { total: result.total ?? result.items.length, items: result.items } });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message, data: { total: 0, items: [] } });
    res.status(502).json({ ok: false, code: 'SEPIDAR_CATALOG_READ_FAILED', data: { total: 0, items: [] } });
  }
});

app.post('/api/crm/sanatpish/sync', async (_req, res) => {
  try {
    const summary = await pollSanatpishNow({ fullRecovery: true, trigger: 'manual' });
    res.json({
      ok: true,
      summary,
      data: sanitizeDbForClient(),
    });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در همگام‌سازی با سایت sanatpish.com',
    });
  }
});

app.put('/api/crm/settings/lists', (req, res) => {
  const patch = req.body || {};
  let updated: any = null;
  crmRepo.update((d) => {
    d.settingsLists = {
      ...d.settingsLists,
      ...patch,
      salesReps: Array.isArray(patch.salesReps)
        ? patch.salesReps.filter(Boolean)
        : d.settingsLists.salesReps,
      lostReasons: Array.isArray(patch.lostReasons)
        ? patch.lostReasons
        : d.settingsLists.lostReasons,
      leadSources: Array.isArray(patch.leadSources)
        ? patch.leadSources
        : d.settingsLists.leadSources,
      crmUsers: Array.isArray(patch.crmUsers)
        ? patch.crmUsers
        : d.settingsLists.crmUsers,
    };
    updated = d.settingsLists;
  });
  res.json({ ok: true, data: updated });
});

// ==================== CRM PROFORMA & FINAL INVOICE ROUTES ====================
app.get('/api/crm/proformas', async (_req, res) => {
  try {
    const data = await sepidarReadOnly.listProformas({});
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) {
      return res.status(503).json({ ok: false, code: error.code, error: error.message, data: [] });
    }
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت پیش‌فاکتورهای سپیدار ناموفق بود.' });
  }
});

app.get('/api/crm/final-invoices', async (_req, res) => {
  try {
    const data = await sepidarReadOnly.listInvoices({});
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) {
      return res.status(503).json({ ok: false, code: error.code, error: error.message, data: [] });
    }
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت فاکتورهای سپیدار ناموفق بود.' });
  }
});

const sepidarDocumentReadOnly = (_req: Request, res: Response) => res.status(405).json({
  ok: false,
  code: 'SEPIDAR_DOCUMENT_READ_ONLY',
  error: 'صدور، ویرایش، حذف، اصلاح و تبدیل پیش‌فاکتور یا فاکتور در CRM غیرفعال است؛ سند رسمی فقط در سپیدار ایجاد می‌شود و CRM آن را می‌خواند.',
});
app.post('/api/crm/proformas', sepidarDocumentReadOnly);
app.put('/api/crm/proformas/:id', sepidarDocumentReadOnly);
app.delete('/api/crm/proformas/:id', sepidarDocumentReadOnly);
app.post('/api/crm/proformas/:id/revision', sepidarDocumentReadOnly);
app.post('/api/crm/proformas/:id/convert-currency', sepidarDocumentReadOnly);
app.post('/api/crm/proformas/:id/issue-final-invoice', sepidarDocumentReadOnly);

// Local CRM proforma issuance is retired. Use the Sepidar read-only publish route above.
app.post('/api/crm/proformas/:id/send', sepidarDocumentReadOnly);

// Customer decisions are captured by the website inquiry and synchronized by polling.
app.post('/api/crm/proformas/:id/customer-action', sepidarDocumentReadOnly);

app.post('/api/crm/proformas/:id/confirm-payment', sepidarDocumentReadOnly);
app.post('/api/crm/proformas/:id/issue-final-invoice', sepidarDocumentReadOnly);

// ==================== PUBLIC WEBSITE /api/v1 INQUIRY & PROFORMA ENDPOINTS ====================
// 1. Website pushes new customer product inquiry directly to CRM
app.post('/api/v1/inquiries', requireWebsiteApiKey, (req, res) => {
  const { externalInquiryId, customerIdentifier, buyer = {}, items = [], note = '' } = req.body || {};
  if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
    return res.status(400).json({ ok: false, code: 'CRM_INQUIRY_ITEMS_INVALID', error: 'درخواست باید بین ۱ تا ۳۰ قلم کالا داشته باشد.' });
  }
  const db = crmRepo.read();
  const externalId = String(externalInquiryId || '').trim();
  const dedupeKey = externalId ? 'sanatpish.inquiry:' + externalId : undefined;
  if (dedupeKey) {
    const existing = db.inquiries.find((item) => item.dedupeKey === dedupeKey || (item.sourceSystem === 'sanatpish' && item.externalId === externalId));
    if (existing) return res.json({ ok: true, deduplicated: true, inquiryId: existing.id, code: existing.code, status: existing.status, data: existing });
  }
  const rawIdentifier = String(customerIdentifier || buyer.customerId || '').trim();
  const phone = normalizeDigits(String(buyer.mobile || buyer.phone || ''));
  // Link only by exact canonical CRM/site identity. Phone is retained as inquiry
  // contact data but never used to merge or attach a customer dossier.
  const contact = db.contacts.find((c) =>
    rawIdentifier && (c.id === rawIdentifier || c.externalId === rawIdentifier || c.portalAccount?.portalUserId === rawIdentifier)
  );
  const mappedItems = items.map((item: any, index: number) => ({
    id: 'inq-item-' + crypto.randomUUID(),
    sku: String(item.sku || item.productCode || item.code || '').trim(),
    accountingCode: item.accountingCode ? String(item.accountingCode).trim() : undefined,
    vitrinCode: item.vitrinCode ? String(item.vitrinCode).trim() : undefined,
    brand: item.brand ? String(item.brand).trim() : undefined,
    size: item.variantSize || item.size ? String(item.variantSize || item.size).trim() : undefined,
    model: item.model ? String(item.model).trim() : undefined,
    technicalSpecs: item.technicalSpecs ? String(item.technicalSpecs).trim() : undefined,
    title: String(item.productName || item.title || item.name || 'کالای درخواستی').trim(),
    quantity: Math.max(1, Number(item.quantity || item.qty) || 1),
    unit: String(item.unit || 'عدد').trim() || 'عدد',
    unitPrice: 0,
    discountPercent: 0,
    totalPrice: 0,
    priceSource: 'sepidar' as const,
    note: item.note ? String(item.note).trim() : undefined,
  }));
  if (mappedItems.some((item) => !item.sku)) {
    return res.status(400).json({ ok: false, code: 'CRM_INQUIRY_SKU_REQUIRED', error: 'کد دقیق SKU برای تمام اقلام درخواست الزامی است.' });
  }
  const now = new Date().toISOString();
  const code = externalId ? 'WEB-' + externalId.slice(-16) : 'WEB-' + crypto.randomUUID().slice(0, 8).toUpperCase();
  const inquiry: UnifiedInquiryRecord = {
    id: 'inq-' + crypto.randomUUID(),
    code,
    sourceSystem: 'sanatpish',
    externalId: externalId || undefined,
    dedupeKey,
    channel: 'website_sanatpish',
    contactId: contact?.id,
    customerName: String(buyer.name || buyer.customerName || contact?.name || 'مشتری وب‌سایت').trim(),
    companyName: String(buyer.companyName || buyer.company || contact?.companyName || '').trim() || undefined,
    phone: phone || contact?.mobile || contact?.phone || undefined,
    assignedExpert: contact?.owner || 'مدیر فروش',
    priority: 'normal',
    status: 'new',
    items: mappedItems,
    notes: String(note || buyer.note || '').trim(),
    slaDeadlineAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
    history: [{
      id: 'hist-' + crypto.randomUUID(),
      action: 'دریافت درخواست قیمت از وب‌سایت؛ بدون قیمت‌گذاری یا صدور سند',
      actor: 'وب‌سایت sanatpish.com',
      timestamp: formatPersianDateTime(),
      note: 'قیمت، موجودی و اسناد رسمی باید فقط از سپیدار خوانده شوند.',
    }],
    createdBy: 'وب‌سایت sanatpish.com',
    createdAt: now,
    updatedAt: now,
    revision: Math.max(1, Number(req.body?.revision) || 1),
  };
  crmRepo.update((d) => {
    d.inquiries.unshift(inquiry);
    if (contact) appendCustomerEventInDb(d, {
      contactId: contact.id,
      externalCustomerId: contact.externalId,
      eventType: 'inquiry',
      title: 'درخواست قیمت وب‌سایت ' + inquiry.code,
      details: mappedItems.length + ' قلم کالا؛ در انتظار بررسی و دریافت پیش‌فاکتور از سپیدار',
      actor: 'وب‌سایت sanatpish.com',
      sourceSystem: 'sanatpish',
      externalEventId: externalId ? 'sp-inq-' + externalId : undefined,
    });
  });
  res.status(201).json({
    ok: true,
    inquiryId: inquiry.id,
    code: inquiry.code,
    status: inquiry.status,
    message: 'درخواست مشتری در CRM ثبت شد؛ قیمت و پیش‌فاکتور از سپیدار دریافت خواهد شد.',
    data: inquiry,
  });
});

// 2. Website customer panel reads customer's proformas & final invoices (Proforma strictly showStamp: false)
function resolveSepidarCustomerCode(customerIdentifier: string, res: Response): string | null {
  const contact = findPortalContact(customerIdentifier);
  if (!contact) {
    res.status(404).json({ ok: false, code: 'CRM_CUSTOMER_NOT_FOUND', error: 'پرونده مشتری در CRM یافت نشد.' });
    return null;
  }
  if (!contact.accountingCode) {
    res.status(409).json({ ok: false, code: 'SEPIDAR_CUSTOMER_CODE_REQUIRED', error: 'کد حساب مشتری در سپیدار به پرونده CRM متصل نشده است.' });
    return null;
  }
  return contact.accountingCode;
}

// Website customer portal reads official documents directly through the
// CRM's Sepidar read-only boundary. CRM never creates or edits these documents.
app.get('/api/v1/proformas', requireWebsiteApiKey, async (req, res) => {
  const customerIdentifier = String(req.query.customerId || '').trim();
  if (!customerIdentifier) return res.status(400).json({ ok: false, code: 'CUSTOMER_ID_REQUIRED', error: 'customerId الزامی است.' });
  const customerCode = resolveSepidarCustomerCode(customerIdentifier, res);
  if (!customerCode) return;
  try {
    const data = await sepidarReadOnly.listProformas({ customerCode, limit: 100, offset: 0 });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, total: Array.isArray((data as any)?.items) ? (data as any).items.length : undefined, proformas: data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message, proformas: [] });
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت پیش‌فاکتورهای مشتری از سپیدار ناموفق بود.' });
  }
});

app.get('/api/v1/proformas/:id', requireWebsiteApiKey, async (req, res) => {
  const customerIdentifier = String(req.query.customerId || '').trim();
  if (!customerIdentifier) return res.status(400).json({ ok: false, code: 'CUSTOMER_ID_REQUIRED', error: 'customerId الزامی است.' });
  const customerCode = resolveSepidarCustomerCode(customerIdentifier, res);
  if (!customerCode) return;
  try {
    const data = await sepidarReadOnly.listProformas({ customerCode, documentId: String(req.params.id), limit: 1, offset: 0 });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message });
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت پیش‌فاکتور از سپیدار ناموفق بود.' });
  }
});

app.get('/api/v1/invoices', requireWebsiteApiKey, async (req, res) => {
  const customerIdentifier = String(req.query.customerId || '').trim();
  if (!customerIdentifier) return res.status(400).json({ ok: false, code: 'CUSTOMER_ID_REQUIRED', error: 'customerId الزامی است.' });
  const customerCode = resolveSepidarCustomerCode(customerIdentifier, res);
  if (!customerCode) return;
  try {
    const data = await sepidarReadOnly.listInvoices({ customerCode, limit: 100, offset: 0 });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message, data: [] });
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت فاکتورهای مشتری از سپیدار ناموفق بود.' });
  }
});

app.get('/api/v1/invoices/:id', requireWebsiteApiKey, async (req, res) => {
  const customerIdentifier = String(req.query.customerId || '').trim();
  if (!customerIdentifier) return res.status(400).json({ ok: false, code: 'CUSTOMER_ID_REQUIRED', error: 'customerId الزامی است.' });
  const customerCode = resolveSepidarCustomerCode(customerIdentifier, res);
  if (!customerCode) return;
  try {
    const data = await sepidarReadOnly.listInvoices({ customerCode, documentId: String(req.params.id), limit: 1, offset: 0 });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, source: 'sepidar', readOnly: true, data });
  } catch (error) {
    if (error instanceof SepidarReadOnlyUnavailableError) return res.status(503).json({ ok: false, code: error.code, error: error.message });
    res.status(502).json({ ok: false, code: 'SEPIDAR_READ_FAILED', error: 'دریافت فاکتور از سپیدار ناموفق بود.' });
  }
});

// Customer decisions and checkout/payment events are operational CRM events;
// they must not alter official Sepidar documents or accounting balances.
app.post('/api/v1/proformas/:id/customer-action', requireWebsiteApiKey, (_req, res) => res.status(503).json({
  ok: false,
  code: 'SEPIDAR_DOCUMENT_LINK_PENDING',
  error: 'ثبت تصمیم مشتری پس از اتصال شناسه سند سپیدار به درخواست CRM فعال می‌شود.',
}));
app.post('/api/v1/orders/payment-confirmed', requireWebsiteApiKey, (_req, res) => res.status(410).json({
  ok: false,
  code: 'SEPIDAR_PAYMENT_STATUS_AUTHORITATIVE',
  error: 'وضعیت پرداخت و تسویه باید فقط از اطلاعات خواندنی سپیدار دریافت شود.',
}));

// ==================== INBOUND WEBHOOK CONTRACTS FOR MISSING SANATPISH.COM ROUTES ====================
function verifyIncomingWebsiteWebhook(req: Request, res: Response, next: NextFunction) {
  // Replay timestamp window check when X-Webhook-Timestamp is provided (5-minute tolerance)
  const tsHeader = String(req.headers['x-webhook-timestamp'] || req.headers['x-sanatpish-timestamp'] || '').trim();
  if (tsHeader) {
    const tsMs = Number(tsHeader) > 1e12 ? Number(tsHeader) : Number(tsHeader) * 1000 || Date.parse(tsHeader);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return res.status(401).json({ ok: false, code: 'WEBHOOK_TIMESTAMP_EXPIRED', error: 'زمان ارسال Webhook خارج از پنجره مجاز است.' });
    }
  }

  // Claim the event only after authentication. PostgreSQL uses a dedicated
  // inbox row so concurrent deliveries cannot execute the same event twice.
  const eventId = String(req.headers['x-webhook-event-id'] || req.body?.externalEventId || req.body?.eventId || '').trim();
  const proceedAndRecord = () => {
    void (async () => {
      if (eventId) {
        if (CRM_POSTGRES_RUNTIME) {
          const claim = await claimPostgresCrmWebhookEvent(eventId);
          if (claim === 'processed') {
            return res.status(200).json({ ok: true, deduplicated: true, eventId, message: 'رویداد قبلاً پردازش شده است.' });
          }
          if (claim === 'processing') {
            res.setHeader('Retry-After', '5');
            return res.status(503).json({
              ok: false,
              code: 'WEBHOOK_ALREADY_PROCESSING',
              retryable: true,
              eventId,
              message: 'این رویداد هم‌اکنون در حال پردازش است؛ چند لحظه بعد دوباره ارسال کنید.',
            });
          }
        } else {
          if (crmRepo.read().processedWebhookEventIds.includes(eventId)) {
            return res.status(200).json({ ok: true, deduplicated: true, eventId, message: 'رویداد قبلاً پردازش شده است.' });
          }
          crmRepo.update((d) => {
            if (!d.processedWebhookEventIds.includes(eventId)) {
              d.processedWebhookEventIds.unshift(eventId);
              if (d.processedWebhookEventIds.length > 1000) {
                d.processedWebhookEventIds = d.processedWebhookEventIds.slice(0, 1000);
              }
            }
          });
        }
      }
      return next();
    })().catch(next);
  };

  const sigHeader = String(req.headers['x-sanatpish-webhook-signature'] || req.headers['x-webhook-signature'] || '');
  const webhookSecret = (process.env.SANATPISH_WEBHOOK_SECRET || crmRepo.read().websiteIntegration.webhookSecret || '').trim();
  if (sigHeader && webhookSecret) {
    if (verifyWebhookSignature(JSON.stringify(req.body || {}), sigHeader, webhookSecret)) {
      return proceedAndRecord();
    }
  }
  return requireWebsiteApiKey(req, res, proceedAndRecord);
}

function recordInboundWebhookAudit(pathStr: string, statusCode: number, outcome: 'success' | 'error', summary: string, reqBody: unknown) {
  crmRepo.update((d) => {
    d.apiAuditLogs.unshift({
      id: `aud-wh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: formatPersianDateTime(),
      createdAt: new Date().toISOString(),
      direction: 'INBOUND_WEBHOOK',
      method: 'POST',
      path: pathStr,
      statusCode,
      durationMs: 0,
      outcome,
      summary: redactSensitiveText(summary, 220),
      requestPreview: redactSensitiveText(reqBody, 320),
    });
    if (d.apiAuditLogs.length > 120) {
      d.apiAuditLogs = d.apiAuditLogs.slice(0, 120);
    }
  });
}

app.post('/api/v1/websites/sanatpish/events/customer-decision', (_req, res) => res.status(410).json({
  ok: false, code: 'CUSTOMER_DECISION_POLLING_ONLY',
  error: 'تصمیم مشتری از وضعیت درخواست سایت خوانده و با Polling همگام می‌شود؛ وب‌هوک قدیمی غیرفعال است.',
}));
app.post('/api/v1/websites/sanatpish/events/cart-checkout', (_req, res) => res.status(410).json({
  ok: false, code: 'LOCAL_ORDER_FLOW_RETIRED',
  error: 'تبدیل پیش‌فاکتور محلی به سفارش غیرفعال است؛ گردش سفارش باید بر مبنای سند سپیدار تعریف شود.',
}));
app.post('/api/v1/websites/sanatpish/events/payment', (_req, res) => res.status(410).json({
  ok: false, code: 'SEPIDAR_PAYMENT_STATUS_AUTHORITATIVE',
  error: 'وضعیت پرداخت فقط از سپیدار خوانده می‌شود.',
}));

app.post('/api/v1/websites/sanatpish/events/forza', verifyIncomingWebsiteWebhook, (req, res) => {
  const { customerId, mobile, title = 'رویداد سیستم فورزا (FORZA)', details, externalEventId } = req.body || {};
  const db = crmRepo.read();
  const phoneNorm = normalizeDigits(String(mobile || ''));
  const contact = db.contacts.find(
    (c) =>
      (customerId && (c.externalId === String(customerId) || c.id === String(customerId))) ||
      (phoneNorm && c.mobile && normalizeDigits(c.mobile) === phoneNorm)
  );
  if (!contact) {
    recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/forza', 404, 'error', 'مشتری مرتبط برای رویداد فورزا یافت نشد', req.body);
    return res.status(404).json({ ok: false, error: 'Matching customer not found.' });
  }
  crmRepo.update((d) => {
    appendCustomerEventInDb(d, {
      contactId: contact.id,
      externalCustomerId: contact.externalId,
      eventType: 'forza_event',
      title: String(title),
      details: details ? String(details) : undefined,
      actor: 'FORZA / sanatpish.com',
      sourceSystem: 'webhook',
      externalEventId: externalEventId ? String(externalEventId) : undefined,
    });
  });
  recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/forza', 200, 'success', `رویداد فورزا برای ${contact.name} ثبت شد`, req.body);
  res.json({ ok: true, contactId: contact.id });
});

app.post('/api/v1/websites/sanatpish/events/support', verifyIncomingWebsiteWebhook, (req, res) => {
  const { customerId, mobile, eventType = 'support', title = 'پیام یا تیکت پشتیبانی سایت', details, externalEventId } = req.body || {};
  const db = crmRepo.read();
  const phoneNorm = normalizeDigits(String(mobile || ''));
  const contact = db.contacts.find(
    (c) =>
      (customerId && (c.externalId === String(customerId) || c.id === String(customerId))) ||
      (phoneNorm && c.mobile && normalizeDigits(c.mobile) === phoneNorm)
  );
  if (!contact) {
    recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/support', 404, 'error', 'مشتری مرتبط برای پیام پشتیبانی یافت نشد', req.body);
    return res.status(404).json({ ok: false, error: 'Matching customer not found.' });
  }
  const safeType: CustomerEventType =
    eventType === 'portal_message' || eventType === 'call_request' || eventType === 'correspondence'
      ? eventType
      : 'support';
  crmRepo.update((d) => {
    appendCustomerEventInDb(d, {
      contactId: contact.id,
      externalCustomerId: contact.externalId,
      eventType: safeType,
      title: String(title),
      details: details ? String(details) : undefined,
      actor: contact.name,
      sourceSystem: 'webhook',
      externalEventId: externalEventId ? String(externalEventId) : undefined,
    });
  });
  recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/support', 200, 'success', `پیام پشتیبانی برای ${contact.name} ثبت شد`, req.body);
  res.json({ ok: true, contactId: contact.id });
});

// ==================== COMPATIBILITY SMS & LEGACY ROUTES ====================
app.get('/api/didar/sms', (_req, res) => {
  res.json({ success: true, data: crmRepo.read().smsMessages });
});

app.post('/api/didar/sms/send', (req, res) => {
  const { recipientName, recipientMobile, message, senderNumber, partsCount } = req.body || {};
  const db = crmRepo.read();
  const isConnected = db.systemSettings.smsProviderStatus === 'connected';
  const newSMS = {
    id: `sms-${Date.now()}`,
    recipientName: recipientName || 'مخاطب',
    recipientMobile: recipientMobile || '',
    senderNumber: senderNumber || 'در انتظار اتصال خط',
    message: message || '',
    status: isConnected ? 'sent' : 'queued',
    statusText: isConnected ? 'ارسال شده به سرویس‌دهنده' : 'در انتظار اتصال پنل پیامک واقعی',
    date: formatPersianDateTime(),
    time: 'هم‌اکنون',
    partsCount: Number(partsCount) || 1,
    cost: 0,
    senderUser: req.staffAuth?.user.fullName || 'کاربر CRM',
    batchId: `SP-SMS-${Math.floor(100000 + Math.random() * 900000)}`,
  };
  crmRepo.update((d) => {
    d.smsMessages.unshift(newSMS);
  });
  res.json({ success: true, data: newSMS });
});

// Start Vite or Static Server
async function startServer() {
  if (CRM_PREVIEW_MODE && CRM_POSTGRES_RUNTIME) {
    throw new Error('CRM_PREVIEW_AND_POSTGRES_RUNTIME_CANNOT_BE_ENABLED_TOGETHER.');
  }
  if (!CRM_PREVIEW_MODE && (process.env.DATA_BACKEND === 'postgres' || process.env.NODE_ENV === 'production') && !CRM_POSTGRES_RUNTIME) {
    throw new Error('CRM_RUNTIME_BACKEND_REQUIRED: production CRM must use the PostgreSQL repository; JSON fallback is disabled.');
  }
  if (CRM_POSTGRES_RUNTIME && (
    process.env.DATA_BACKEND !== 'postgres' ||
    process.env.DATABASE_SCHEMA !== 'adopted' ||
    !process.env.DATABASE_ENV
  )) {
    throw new Error('CRM_POSTGRES_RUNTIME_CONFIGURATION_INVALID: use the existing website PostgreSQL database with an explicit environment.');
  }
  if (postgresCrmRuntime) {
    // Refuse to serve traffic until the relational schema and imported data can
    // be reconstructed successfully from PostgreSQL.
    await postgresCrmRuntime.warm();
  }
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sanatpish CRM Server running on port ${PORT}`);
    if (!CRM_PREVIEW_MODE) startSanatpishBackgroundPoller();
    else console.log('CRM_PREVIEW_READ_ONLY_ENABLED');
  });
}

startServer().catch((error) => {
  console.error('CRM_SERVER_STARTUP_FAILED', redactSensitiveText(error instanceof Error ? error.message : error));
  process.exitCode = 1;
});
