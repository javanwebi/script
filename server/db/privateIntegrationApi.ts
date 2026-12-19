import type { Express, Request, Response } from 'express';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { database, databaseEnabled, adoptedSchema } from './connection';
import { readPortal, writePortal } from './repository';
import { registerPrivateIntegrationResourcesApi } from './privateIntegrationResourcesApi';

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
  const result: InquiryRow = {
    id: String(inquiry.id || ''),
    inquiryNumber: String(inquiry.inquiryNumber || inquiry.id || ''),
    source: String(inquiry.source || 'sanatpish.com'),
    customerId: inquiry.customerId ? String(inquiry.customerId) : null,
    customerName: String(inquiry.customerName || ''),
    companyName: String(inquiry.companyName || inquiry.company || ''),
    productCode: String(inquiry.productCode || ''),
    productName: String(inquiry.productName || ''),
    requestedQty: Number(inquiry.requestedQty || 0),
    notes: String(inquiry.notes || ''),
    status: String(inquiry.status || 'pending'),
    createdAt: inquiry.createdAt || null,
    answeredPrice: inquiry.answeredPrice === undefined ? null : Number(inquiry.answeredPrice),
    subtotalAmount: inquiry.subtotalAmount === undefined ? null : Number(inquiry.subtotalAmount),
    taxEnabled: inquiry.taxEnabled === true,
    taxPercent: inquiry.taxPercent === undefined ? 0 : Number(inquiry.taxPercent),
    taxAmount: inquiry.taxAmount === undefined ? 0 : Number(inquiry.taxAmount),
    paymentMethods: Array.isArray(inquiry.paymentMethods) ? inquiry.paymentMethods : ['transfer'],
    paymentTerms: String(inquiry.paymentTerms || ''),
    sellerInfo: inquiry.sellerInfo && typeof inquiry.sellerInfo === 'object' ? inquiry.sellerInfo : null,
    customerDecision: inquiry.customerDecision || null,
    customerDecisionAt: inquiry.customerDecisionAt || null,
    convertedOrderId: inquiry.convertedOrderId || null,
    quoteExternalReference: inquiry.quoteExternalReference || null,
    answeredAt: inquiry.answeredAt || null,
    priceValidityDate: inquiry.priceValidityDate || null,
    items: Array.isArray(inquiry.items) ? inquiry.items : [],
  };
  if (includePhone) result.phone = String(inquiry.phone || '');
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

async function answerInquiry(req: Request, res: Response, identity: AuthenticatedIntegration) {
  requireScope(identity, 'quotes:write');
  const id = String(req.params.id || '').trim();
  if (!id || id.length > 120) throw apiError(400, 'شناسه استعلام معتبر نیست.');
  const expectedRevision = Number(req.body?.expectedRevision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw apiError(400, 'expectedRevision معتبر و الزامی است.');
  // Commercial rule: a quoted price is valid for exactly 24 hours. Do not accept a
  // caller-controlled extension; the deadline is calculated from the server timestamp below.
  const validityDays = 1;
  if (req.body?.validityDays !== undefined && Number(req.body.validityDays) !== validityDays)
    throw apiError(400, 'اعتبار پیش‌فاکتور در این مسیر دقیقاً ۲۴ ساعت است.');
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  const externalReference = typeof req.body?.externalReference === 'string' ? req.body.externalReference.trim().slice(0, 100) : '';
  if (req.body?.currency !== undefined && req.body.currency !== 'TOMAN') throw apiError(400, 'در این نسخه واحد مبلغ باید TOMAN باشد.');

  const db = await readPortal();
  if (db.revision !== expectedRevision) throw apiError(409, 'اطلاعات از زمان دریافت تغییر کرده است؛ استعلام را دوباره دریافت کنید.');
  const all = Array.isArray(db.values.atlas_admin_inquiries_v1) ? db.values.atlas_admin_inquiries_v1 as InquiryRow[] : [];
  const index = all.findIndex(item => String(item.id) === id);
  if (index < 0) throw apiError(404, 'استعلام موردنظر پیدا نشد.');
  const current = all[index];
  if (!['pending','reviewing'].includes(String(current.status || 'pending'))) {
    throw apiError(409, 'این استعلام دیگر در وضعیت قابل پاسخ‌گویی نیست.');
  }

  const sourceItems = Array.isArray(current.items) && current.items.length
    ? current.items
    : [{ productCode: current.productCode, productName: current.productName, quantity: current.requestedQty }];
  const submittedItems = Array.isArray(req.body?.items) ? req.body.items : null;
  let pricedItems: InquiryRow[];
  if (submittedItems) {
    if (submittedItems.length !== sourceItems.length) throw apiError(400, 'برای تمام اقلام استعلام باید قیمت ارسال شود.');
    pricedItems = sourceItems.map((source: InquiryRow) => {
      const match = submittedItems.find((item: InquiryRow) => String(item?.productCode || '') === String(source.productCode || ''));
      if (!match) throw apiError(400, 'قیمت یکی از اقلام استعلام ارسال نشده است.');
      const unitPrice = Number(match.unitPrice);
      const discountPercent = Number(match.discountPercent ?? 0);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 1000000000000 ||
          !Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
        throw apiError(400, 'قیمت یا درصد تخفیف یکی از اقلام معتبر نیست.');
      }
      const suggestedPrice = Math.round(unitPrice * (1 - discountPercent / 100));
      const quantity = Number(source.quantity || 1);
      if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(suggestedPrice) || suggestedPrice < 0) {
        throw apiError(400, 'تعداد یا مبلغ یکی از اقلام معتبر نیست.');
      }
      return { ...source, unitPriceToman: Math.round(unitPrice), discountPercent, suggestedPrice };
    });
  } else {
    if (sourceItems.length !== 1) throw apiError(400, 'برای استعلام چندقلمی باید آرایه items ارسال شود.');
    const unitPrice = Number(req.body?.unitPrice ?? req.body?.price);
    const discountPercent = Number(req.body?.discountPercent ?? 0);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 1000000000000 ||
        !Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
      throw apiError(400, 'قیمت یا درصد تخفیف معتبر نیست.');
    }
    const suggestedPrice = Math.round(unitPrice * (1 - discountPercent / 100));
    pricedItems = [{ ...sourceItems[0], unitPriceToman: Math.round(unitPrice), discountPercent, suggestedPrice }];
  }

  const subtotal = pricedItems.reduce((sum, item) => sum + Number(item.suggestedPrice) * Number(item.quantity || 1), 0);
  if (!Number.isSafeInteger(subtotal) || subtotal <= 0) throw apiError(400, 'مبلغ پایه پیش‌فاکتور معتبر نیست.');
  const taxEnabled = req.body?.taxEnabled !== false;
  const taxPercent = req.body?.taxPercent === undefined ? 10 : Number(req.body.taxPercent);
  if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100)
    throw apiError(400, 'نرخ مالیات باید بین صفر تا صد باشد.');
  const taxAmount = taxEnabled ? Math.round(subtotal * taxPercent / 100) : 0;
  const total = subtotal + taxAmount;
  if (!Number.isSafeInteger(total) || total <= 0) throw apiError(400, 'مبلغ نهایی پیش‌فاکتور معتبر نیست.');
  const allowedPaymentMethods = ['transfer', 'credit'];
  const paymentMethods: string[] = Array.isArray(req.body?.paymentMethods)
    ? [...new Set<string>(req.body.paymentMethods.map((value: unknown) => String(value)))]
    : ['transfer'];
  if (!paymentMethods.length || paymentMethods.some(method => !allowedPaymentMethods.includes(method)))
    throw apiError(400, 'روش‌های پرداخت پیش‌فاکتور معتبر نیستند.');
  const paymentTerms = typeof req.body?.paymentTerms === 'string' ? req.body.paymentTerms.trim().slice(0, 1000) : '';
  const sellerSource = req.body?.sellerInfo && typeof req.body.sellerInfo === 'object' && !Array.isArray(req.body.sellerInfo)
    ? req.body.sellerInfo : {};
  const sellerInfo: InquiryRow = {};
  for (const field of ['legalName', 'companyName', 'nationalId', 'economicCode', 'registrationNumber', 'address', 'phone', 'postalCode', 'bankName', 'bankIban', 'bankCard', 'accountHolder'])
    if (typeof sellerSource[field] === 'string') sellerInfo[field] = sellerSource[field].trim().slice(0, 300);
  const answeredAt = new Date();
  const updated: InquiryRow = {
    ...current,
    status: 'answered',
    answeredPrice: total,
    subtotalAmount: subtotal,
    taxEnabled,
    taxPercent,
    taxAmount,
    paymentMethods,
    paymentTerms,
    sellerInfo,
    customerDecision: null,
    customerDecisionAt: null,
    convertedOrderId: null,
    priceValidityDate: new Date(answeredAt.getTime() + validityDays * 86400000).toISOString(),
    validityHours: validityDays * 24,
    currency: 'TOMAN',
    items: pricedItems,
    adminReply: note || current.adminReply || null,
    quoteExternalReference: externalReference || null,
    answeredAt: answeredAt.toISOString(),
  };
  all[index] = updated;
  db.values.atlas_admin_inquiries_v1 = all;
  await writePortal(db, db.revision, false, ['atlas_admin_inquiries_v1']);
  await writeEvent(identity.id, 'inquiry_quoted', req.method, req.path, 200, requestIp(req));
  return res.json({
    success: true,
    inquiry: safeInquiry(updated, identity.scopes.includes('customers:read')),
    quote: { currency: 'TOMAN', totalAmount: total, validUntil: updated.priceValidityDate, externalReference: externalReference || null },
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

  app.post('/api/v1/inquiries/:id/response', async (req, res) => {
    res.setHeader('Cache-Control', 'private,no-store');
    try {
      const identity = await authenticateIntegration(req);
      return await answerInquiry(req, res, identity);
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      await writeEvent(null, 'inquiry_response_failed', req.method, req.path, status, requestIp(req));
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
