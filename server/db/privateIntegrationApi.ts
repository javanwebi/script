import type { Express, Request, Response } from 'express';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { database, databaseEnabled, adoptedSchema } from './connection';
import { readPortal, writePortal } from './repository';
import { registerPrivateIntegrationResourcesApi } from './privateIntegrationResourcesApi';
import { parseQuotePaymentPolicy } from '../../crm/server/quotePaymentPolicy';

type IntegrationClient = {
  id: string;
  client_id: string;
  name: string;
  scopes: string[];
  allowed_ips: string[];
  expires_at: string | null;
  is_active: boolean;
};

type AuthenticatedIntegration = {
  id: string;
  clientId: string;
  name: string;
  scopes: string[];
  expiresAt: string;
};

const TOKEN_TTL_SECONDS = 900;
const TOKEN_PREFIX = 'spat_';
const tokenAttempts = new Map<string, { count: number; resetAt: number }>();

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const normalizeIp = (value: string) => value.startsWith('::ffff:') ? value.slice(7) : value;
const requestIp = (req: Request) => normalizeIp(String(req.ip || req.socket.remoteAddress || 'unknown'));

function apiError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function databaseReady() {
  if (!databaseEnabled() || !adoptedSchema()) throw apiError(503, 'پایگاه داده اصلی صنعت پیش آماده نیست.');
}

function responseError(res: Response, error: unknown) {
  const item = error as { status?: number; message?: string };
  const status = Number.isInteger(item?.status) ? Number(item.status) : 503;
  if (status >= 500) console.error('[Private API]', error instanceof Error ? error.name : 'service-unavailable');
  if (res.headersSent) return res.destroy();
  return res.status(status).json({
    success: false,
    code: status === 401 ? 'INVALID_API_CREDENTIALS' : status === 403 ? 'API_SCOPE_FORBIDDEN' : 'API_REQUEST_FAILED',
    message: status < 500 ? String(item?.message || 'درخواست معتبر نیست.') : 'سرویس API موقتاً در دسترس نیست.',
  });
}

function verifyClientSecret(secret: string, saltText: string, expectedHex: string): boolean {
  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(expectedHex, 'hex');
    if (salt.length < 16 || expected.length !== 64) return false;
    const actual = scryptSync(secret, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function allowlistedIp(client: IntegrationClient, ip: string): boolean {
  const allowed = Array.isArray(client.allowed_ips) ? client.allowed_ips : [];
  return allowed.length === 0 || allowed.includes(ip);
}

function rateLimitToken(req: Request, res: Response): boolean {
  const key = requestIp(req);
  const now = Date.now();
  for (const [ip, entry] of tokenAttempts) if (entry.resetAt <= now) tokenAttempts.delete(ip);
  const current = tokenAttempts.get(key);
  if (!current || current.resetAt <= now) {
    tokenAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  current.count += 1;
  if (current.count <= 12) return true;
  res.setHeader('Retry-After', String(Math.max(1, Math.ceil((current.resetAt - now) / 1000))));
  res.status(429).json({ success: false, code: 'TOKEN_RATE_LIMITED', message: 'تعداد تلاش دریافت توکن بیش از حد مجاز است.' });
  return false;
}

async function writeEvent(clientPk: string | null, eventType: string, method: string, path: string, statusCode: number, ip: string) {
  try {
    await database().query(
      'insert into app_private.api_integration_events(client_pk,event_type,method,path,status_code,ip_address) values($1,$2,$3,$4,$5,$6)',
      [clientPk, eventType, method.slice(0, 12), path.slice(0, 180), statusCode, ip.slice(0, 100)]
    );
  } catch {
    console.warn('[Private API] Audit event could not be stored');
  }
}

async function exchangeCredentials(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  if (!rateLimitToken(req, res)) return;
  try {
    databaseReady();
    const grantType = typeof req.body?.grant_type === 'string' ? req.body.grant_type : '';
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id.trim() : '';
    const clientSecret = typeof req.body?.client_secret === 'string' ? req.body.client_secret : '';
    if (grantType !== 'client_credentials' || !/^spc_[A-Za-z0-9_-]{8,80}$/.test(clientId) ||
        clientSecret.length < 24 || clientSecret.length > 180) {
      throw apiError(400, 'مشخصات احراز هویت معتبر نیست.');
    }

    const result = await database().query(
      'select id,client_id,name,secret_salt,secret_hash,scopes,allowed_ips,expires_at,is_active from app_private.api_integration_clients where client_id=$1 limit 1',
      [clientId]
    );
    const client = result.rows[0] as (IntegrationClient & { secret_salt: string; secret_hash: string }) | undefined;
    if (!client || client.is_active !== true ||
        (client.expires_at && new Date(client.expires_at).getTime() <= Date.now()) ||
        !verifyClientSecret(clientSecret, client.secret_salt, client.secret_hash)) {
      throw apiError(401, 'شناسه یا رمز محرمانه اتصال صحیح نیست.');
    }

    const ip = requestIp(req);
    if (!allowlistedIp(client, ip)) throw apiError(403, 'IP این سرور در فهرست مجاز این اتصال نیست.');

    const accessToken = TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
    await database().query(
      'insert into app_private.api_integration_tokens(client_pk,token_hash,scopes,expires_at,created_ip) values($1,$2,$3,$4,$5)',
      [client.id, sha256(accessToken), client.scopes, expiresAt.toISOString(), ip]
    );
    await database().query('update app_private.api_integration_clients set last_used_at=now() where id=$1', [client.id]);
    await writeEvent(client.id, 'token_issued', req.method, '/api/v1/auth/token', 200, ip);

    return res.status(200).json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: TOKEN_TTL_SECONDS,
      scope: client.scopes.join(' '),
      created_at: new Date().toISOString(),
    });
  } catch (error) {
    const status = Number((error as { status?: number })?.status || 503);
    await writeEvent(null, 'token_failed', req.method, '/api/v1/auth/token', status, requestIp(req));
    return responseError(res, error);
  }
}

async function authenticateIntegration(req: Request): Promise<AuthenticatedIntegration> {
  databaseReady();
  const header = String(req.get('authorization') || '');
  const match = /^Bearer\s+(spat_[A-Za-z0-9_-]{35,100})$/.exec(header);
  if (!match) throw apiError(401, 'توکن دسترسی معتبر ارسال نشده است.');

  const result = await database().query(
    `select t.id as token_id,t.scopes,t.expires_at as token_expires_at,
            c.id,c.client_id,c.name,c.allowed_ips,c.is_active,c.expires_at as client_expires_at
       from app_private.api_integration_tokens t
       join app_private.api_integration_clients c on c.id=t.client_pk
      where t.token_hash=$1 and t.revoked_at is null and t.expires_at>now()
      limit 1`,
    [sha256(match[1])]
  );
  const row = result.rows[0];
  if (!row || row.is_active !== true ||
      (row.client_expires_at && new Date(row.client_expires_at).getTime() <= Date.now())) {
    throw apiError(401, 'توکن دسترسی منقضی یا غیرفعال شده است.');
  }

  const client = row as IntegrationClient;
  const ip = requestIp(req);
  if (!allowlistedIp(client, ip)) throw apiError(403, 'IP این سرور در فهرست مجاز این اتصال نیست.');

  await database().query('update app_private.api_integration_tokens set last_used_at=now() where id=$1', [row.token_id]);
  await database().query('update app_private.api_integration_clients set last_used_at=now() where id=$1', [row.id]);
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: String(row.name),
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    expiresAt: new Date(row.token_expires_at).toISOString(),
  };
}

function requireScope(identity: AuthenticatedIntegration, scope: string) {
  if (!identity.scopes.includes(scope)) throw apiError(403, 'این کلید مجوز لازم برای این عملیات را ندارد: ' + scope);
}


type InquiryRow = Record<string, any>;

function safeInquiry(inquiry: InquiryRow, includePhone: boolean) {
  const source = inquiry;
  const items = Array.isArray(source.items) ? source.items.slice(0, 100).map((item: any) => ({
    productCode: String(item?.productCode || item?.sku || ''),
    productName: String(item?.productName || item?.title || ''),
    quantity: Number.isSafeInteger(Number(item?.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 0,
    unit: String(item?.unit || 'عدد').slice(0, 30),
    brand: item?.brand ? String(item.brand).slice(0, 100) : undefined,
  })) : [];
  const rawDocument = source.sepidarDocument && typeof source.sepidarDocument === 'object' ? source.sepidarDocument : null;
  const document = rawDocument && rawDocument.source === 'sepidar' && rawDocument.type === 'proforma' ? {
    source: 'sepidar',
    type: 'proforma',
    id: String(rawDocument.id || ''),
    number: String(rawDocument.number || ''),
    customerCode: String(rawDocument.customerCode || ''),
    customerName: String(rawDocument.customerName || ''),
    issueDate: String(rawDocument.issueDate || ''),
    dueDate: rawDocument.dueDate ? String(rawDocument.dueDate) : null,
    status: String(rawDocument.status || ''),
    currency: rawDocument.currency === 'IRR' ? 'IRR' : 'TOMAN',
    subtotal: Number(rawDocument.subtotal || 0),
    taxAmount: Number(rawDocument.taxAmount || 0),
    totalAmount: Number(rawDocument.totalAmount || 0),
    paymentStatus: rawDocument.paymentStatus ? String(rawDocument.paymentStatus) : null,
    pdfUrl: typeof rawDocument.pdfUrl === 'string' && rawDocument.pdfUrl.startsWith('https://') ? rawDocument.pdfUrl : null,
    lines: Array.isArray(rawDocument.lines) ? rawDocument.lines.slice(0, 100).map((line: any) => ({
      sku: String(line?.sku || ''),
      title: String(line?.title || ''),
      quantity: Number(line?.quantity || 0),
      unit: String(line?.unit || 'عدد'),
      unitPrice: Number(line?.unitPrice || 0),
      totalAmount: Number(line?.totalAmount || 0),
    })) : [],
    relatedInquiryReference: String(rawDocument.relatedInquiryReference || ''),
    asOf: String(rawDocument.asOf || ''),
  } : null;
  const result: Record<string, unknown> = {
    id: String(source.id || ''),
    revision: Math.max(1, Number(source.revision) || 1),
    inquiryNumber: String(source.inquiryNumber || source.id || ''),
    source: String(source.source || 'sanatpish.com'),
    customerId: source.customerId ? String(source.customerId) : null,
    customerName: String(source.customerName || ''),
    companyName: String(source.companyName || source.company || ''),
    productCode: String(source.productCode || items[0]?.productCode || ''),
    productName: String(source.productName || items[0]?.productName || ''),
    requestedQty: Number(source.requestedQty || items.reduce((sum: number, item: any) => sum + item.quantity, 0)),
    notes: String(source.notes || ''),
    status: String(source.status || 'pending'),
    createdAt: source.createdAt || null,
    // Legacy site-local quote amounts and payment terms are never an API source of truth.
    answeredPrice: null,
    subtotalAmount: null,
    taxEnabled: false,
    taxPercent: 0,
    taxAmount: null,
    paymentMethods: [],
    paymentTerms: '',
    crmPaymentPolicy: document ? parseQuotePaymentPolicy(source.crmPaymentPolicy) : null,
    sellerInfo: null,
    customerDecision: source.customerDecision || null,
    customerDecisionAt: source.customerDecisionAt || null,
    convertedOrderId: null,
    quoteExternalReference: document?.number || null,
    sepidarDocument: document,
    answeredAt: document?.asOf || null,
    priceValidityDate: document?.dueDate || null,
    items,
  };
  if (includePhone) result.phone = String(source.phone || '');
  return result;
}
async function listInquiries(req: Request, res: Response, identity: AuthenticatedIntegration) {
  requireScope(identity, 'inquiries:read');
  const db = await readPortal();
  const all = Array.isArray(db.values.atlas_admin_inquiries_v1) ? db.values.atlas_admin_inquiries_v1 as InquiryRow[] : [];
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'pending';
  const allowedStatuses = ['pending','reviewing','answered','quoted','approved','rejected','expired','converted_to_order','all'];
  if (!allowedStatuses.includes(status)) throw apiError(400, 'وضعیت استعلام معتبر نیست.');
  const filtered = status === 'all' ? all : all.filter(item => String(item.status || 'pending') === status);
  const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
  const offset = Math.min(100000, Math.max(0, Math.floor(Number(req.query.offset) || 0)));
  const includePhone = identity.scopes.includes('customers:read');
  return res.json({
    success: true,
    revision: db.revision,
    total: filtered.length,
    limit,
    offset,
    inquiries: filtered.slice(offset, offset + limit).map(item => safeInquiry(item, includePhone)),
  });
}

async function getInquiry(req: Request, res: Response, identity: AuthenticatedIntegration) {
  requireScope(identity, 'inquiries:read');
  const id = String(req.params.id || '').trim();
  if (!id || id.length > 120) throw apiError(400, 'شناسه استعلام معتبر نیست.');
  const db = await readPortal();
  const all = Array.isArray(db.values.atlas_admin_inquiries_v1) ? db.values.atlas_admin_inquiries_v1 as InquiryRow[] : [];
  const inquiry = all.find(item => String(item.id) === id);
  if (!inquiry) throw apiError(404, 'استعلام موردنظر پیدا نشد.');
  return res.json({
    success: true,
    revision: db.revision,
    inquiry: safeInquiry(inquiry, identity.scopes.includes('customers:read')),
  });
}

async function attachSepidarDocument(req: Request, res: Response, identity: AuthenticatedIntegration) {
  requireScope(identity, 'quotes:write');
  const id = String(req.params.id || '').trim();
  if (!id || id.length > 120) throw apiError(400, 'شناسه استعلام معتبر نیست.');
  const expectedRevision = Number(req.body?.expectedRevision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw apiError(400, 'expectedRevision معتبر و الزامی است.');
  const paymentPolicy = parseQuotePaymentPolicy(req.body?.paymentPolicy);
  if (!paymentPolicy) throw apiError(400, 'شرایط پرداخت CRM معتبر نیست؛ پرداخت نقدی آنلاین الزامی است.');
  const source = req.body?.document;
  if (!source || typeof source !== 'object' || Array.isArray(source) || source.source !== 'sepidar' || source.type !== 'proforma')
    throw apiError(400, 'فقط سند پیش‌فاکتور خوانده‌شده از سپیدار قابل اتصال است.');
  const documentId = String(source.id || '').trim();
  const number = String(source.number || '').trim();
  const customerCode = String(source.customerCode || '').trim();
  const customerName = String(source.customerName || '').trim();
  const currency = source.currency;
  const totalAmount = Number(source.totalAmount);
  const subtotal = Number(source.subtotal);
  const taxAmount = Number(source.taxAmount || 0);
  const issueDate = String(source.issueDate || '').trim();
  const dueDate = String(source.dueDate || '').trim();
  const relatedInquiryReference = String(source.relatedInquiryReference || '').trim();
  if (!documentId || documentId.length > 160 || !number || number.length > 100 || !customerCode || customerCode.length > 100 ||
      !customerName || customerName.length > 200 || !['IRR','TOMAN'].includes(currency) ||
      !Number.isSafeInteger(totalAmount) || totalAmount < 0 ||
      !Number.isSafeInteger(subtotal) || subtotal < 0 || !Number.isSafeInteger(taxAmount) || taxAmount < 0 || subtotal + taxAmount !== totalAmount ||
      !Number.isFinite(Date.parse(issueDate)) || !Number.isFinite(Date.parse(dueDate)) || !relatedInquiryReference) {
    throw apiError(400, 'مشخصات سند سپیدار یا شناسه استعلام متناظر معتبر نیست.');
  }
  let pdfUrl: string | null = null;
  if (source.pdfUrl) {
    try {
      const parsed = new URL(String(source.pdfUrl));
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('invalid');
      pdfUrl = parsed.toString();
    } catch {
      throw apiError(400, 'نشانی PDF سپیدار باید HTTPS معتبر باشد.');
    }
  }
  // Reject incomplete/oversized documents rather than silently dropping line items.
  if (!Array.isArray(source.lines) || source.lines.length === 0 || source.lines.length > 100) {
    throw apiError(400, 'تعداد ردیف‌های سند سپیدار باید بین ۱ تا ۱۰۰ باشد. سند ناقص قابل اتصال نیست.');
  }
  const lines = source.lines.map((line: any) => {
    const quantity = Number(line?.quantity);
    const unitPrice = Number(line?.unitPrice);
    const lineTotal = Number(line?.totalAmount);
    const discountAmount = Number(line?.discountAmount || 0);
    if (!String(line?.sku || '').trim() || !String(line?.title || '').trim() ||
        !Number.isSafeInteger(quantity) || quantity <= 0 ||
        !Number.isSafeInteger(unitPrice) || unitPrice < 0 ||
        !Number.isSafeInteger(discountAmount) || discountAmount < 0 || discountAmount > quantity * unitPrice ||
        !Number.isSafeInteger(lineTotal) || lineTotal < 0 || lineTotal !== quantity * unitPrice - discountAmount) {
      throw apiError(400, 'ردیف‌های سند سپیدار معتبر نیستند.');
    }
    return {
      sku: String(line.sku).slice(0, 120),
      title: String(line.title).slice(0, 300),
      quantity,
      unit: String(line.unit || 'عدد').slice(0, 30),
      unitPrice,
      discountAmount,
      totalAmount: lineTotal,
    };
  });
  const db = await readPortal();
  const all = Array.isArray(db.values.atlas_admin_inquiries_v1) ? db.values.atlas_admin_inquiries_v1 as InquiryRow[] : [];
  const index = all.findIndex(item => String(item.id) === id);
  if (index < 0) throw apiError(404, 'استعلام موردنظر پیدا نشد.');
  const current = all[index];
  if (all.some((item, i) => i !== index && item.sepidarDocument?.source === 'sepidar' && String(item.sepidarDocument.id) === documentId)) {
    throw apiError(409, 'این سند سپیدار قبلاً به استعلام دیگری متصل شده است.');
  }
  if (Math.max(1, Number(current.revision) || 1) !== expectedRevision) throw apiError(409, 'اطلاعات استعلام از زمان دریافت تغییر کرده است؛ استعلام را دوباره دریافت کنید.');
  if (!['pending','reviewing','answered'].includes(String(current.status || 'pending'))) {
    throw apiError(409, 'این استعلام در وضعیت قابل اتصال سند نیست.');
  }
  if (relatedInquiryReference !== id) throw apiError(409, 'مرجع سند سپیدار باید دقیقاً با شناسه همین استعلام مطابقت داشته باشد.');
  const requestedItems = Array.isArray(current.items) && current.items.length ? current.items : [{ productCode: current.productCode, quantity: current.requestedQty }];
  const expectedLines = requestedItems.map((item: any) => ({ sku: String(item.productCode || item.sku || '').trim(), quantity: Number(item.quantity || 1) })).sort((a: any, b: any) => a.sku.localeCompare(b.sku) || a.quantity - b.quantity);
  const actualLines = lines.map((line: any) => ({ sku: line.sku, quantity: line.quantity })).sort((a: any, b: any) => a.sku.localeCompare(b.sku) || a.quantity - b.quantity);
  if (JSON.stringify(actualLines) !== JSON.stringify(expectedLines)) throw apiError(409, 'اقلام و تعداد سند سپیدار با درخواست مشتری مطابقت ندارد.');
  const lineSubtotal = lines.reduce((sum: number, line: any) => sum + line.totalAmount, 0);
  if (!Number.isSafeInteger(lineSubtotal) || lineSubtotal !== subtotal) throw apiError(409, 'جمع ردیف‌های سند سپیدار با مبلغ پایه سند مطابقت ندارد.');
  if (current.sepidarDocument?.id && String(current.sepidarDocument.id) !== documentId) {
    throw apiError(409, 'برای این استعلام قبلاً سند سپیدار دیگری ثبت شده است.');
  }
  const document = {
    source: 'sepidar',
    type: 'proforma',
    id: documentId,
    number,
    customerCode,
    customerName,
    issueDate,
    dueDate,
    status: String(source.status || ''),
    currency,
    subtotal,
    taxAmount,
    totalAmount,
    paymentStatus: source.paymentStatus ? String(source.paymentStatus) : null,
    pdfUrl,
    lines,
    relatedInquiryReference,
    asOf: String(source.asOf || new Date().toISOString()),
  };
  const updated: InquiryRow = {
    ...current,
    status: 'answered',
    answeredPrice: null,
    subtotalAmount: null,
    taxEnabled: false,
    taxPercent: 0,
    taxAmount: 0,
    paymentMethods: [],
    paymentTerms: '',
    crmPaymentPolicy: paymentPolicy,
    sellerInfo: null,
    customerDecision: null,
    customerDecisionAt: null,
    convertedOrderId: null,
    quoteExternalReference: number,
    sepidarDocument: document,
    adminReply: 'پیش‌فاکتور رسمی از سپیدار دریافت شد.',
    answeredAt: new Date().toISOString(),
    priceValidityDate: document.dueDate,
    revision: Math.max(1, Number(current.revision) || 1) + 1,
  };
  all[index] = updated;
  db.values.atlas_admin_inquiries_v1 = all;
  await writePortal(db, db.revision, false, ['atlas_admin_inquiries_v1']);
  await writeEvent(identity.id, 'sepidar_proforma_attached_to_inquiry', req.method, req.path, 200, requestIp(req));
  return res.json({
    success: true,
    source: 'sepidar',
    readOnlyDocument: true,
    inquiry: safeInquiry(updated, identity.scopes.includes('customers:read')),
    document,
    revision: db.revision,
  });
}

export function registerPrivateIntegrationApi(app: Express) {
  app.post('/api/v1/auth/token', (req, res) => { void exchangeCredentials(req, res); });

  app.get('/api/v1/integrations/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const identity = await authenticateIntegration(req);
      requireScope(identity, 'integration:identity:read');
      await writeEvent(identity.id, 'identity_read', req.method, req.path, 200, requestIp(req));
      return res.json({
        success: true,
        client: { clientId: identity.clientId, name: identity.name, scopes: identity.scopes },
        tokenExpiresAt: identity.expiresAt,
      });
    } catch (error) {
      return responseError(res, error);
    }
  });

  app.get('/api/v1/integrations/ping', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const identity = await authenticateIntegration(req);
      requireScope(identity, 'integration:health:read');
      await writeEvent(identity.id, 'health_check', req.method, req.path, 200, requestIp(req));
      return res.json({ success: true, status: 'ok', apiVersion: 'v1', time: new Date().toISOString() });
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      await writeEvent(null, 'request_failed', req.method, req.path, status, requestIp(req));
      return responseError(res, error);
    }
  });


  app.get('/api/v1/inquiries', async (req, res) => {
    res.setHeader('Cache-Control', 'private,no-store');
    try {
      const identity = await authenticateIntegration(req);
      const result = await listInquiries(req, res, identity);
      await writeEvent(identity.id, 'inquiries_read', req.method, req.path, 200, requestIp(req));
      return result;
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      await writeEvent(null, 'inquiries_read_failed', req.method, req.path, status, requestIp(req));
      return responseError(res, error);
    }
  });

  app.get('/api/v1/inquiries/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'private,no-store');
    try {
      const identity = await authenticateIntegration(req);
      const result = await getInquiry(req, res, identity);
      await writeEvent(identity.id, 'inquiry_read', req.method, req.path, 200, requestIp(req));
      return result;
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      return responseError(res, error);
    }
  });

  app.post('/api/v1/inquiries/:id/response', (_req, res) => res.status(410).json({
    success: false,
    code: 'LOCAL_QUOTE_ISSUANCE_RETIRED',
    message: 'قیمت‌گذاری و صدور پیش‌فاکتور در سایت غیرفعال است؛ سند رسمی فقط از سپیدار دریافت می‌شود.',
  }));

  app.post('/api/v1/inquiries/:id/sepidar-document', async (req, res) => {
    res.setHeader('Cache-Control', 'private,no-store');
    try {
      const identity = await authenticateIntegration(req);
      return await attachSepidarDocument(req, res, identity);
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      await writeEvent(null, 'sepidar_document_attach_failed', req.method, req.path, status, requestIp(req));
      return responseError(res, error);
    }
  });

  registerPrivateIntegrationResourcesApi(app, {
    authenticateIntegration,
    requireScope,
    apiError,
    responseError,
    requestIp,
    writeEvent,
  });

  // Keep the private namespace closed by default: every unimplemented route is a 404,
  // never a fall-through into the storefront preview gate or another API handler.
  app.use('/api/v1', (_req, res) => res.status(404).json({
    success: false,
    code: 'API_ENDPOINT_NOT_FOUND',
    message: 'این مسیر API هنوز پیاده‌سازی نشده است.',
  }));
}
