import crypto from 'crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  addDaysToDate,
  appendCustomerEventInDb,
  computeProformaFinancials,
  ContactRecord,
  crmRepo,
  formatJalaliDate,
  formatPersianDateTime,
  PaymentMethodType,
  redactSensitiveText,
  validateProformaStatusTransition,
} from './db.ts';
import { normalizeDigits, validateExternalHttpUrl } from './security.ts';
import { transaction } from '../../server/db/connection.ts';
import { buildOutboxEvent, type OutboxEvent } from './realtimeEventService.ts';
import { readAdoptedWebsiteInquiries, startAdoptedWebsiteInquiryListener, sharedWebsiteInquiryStoreAvailable, usesAdoptedWebsiteInquirySource, websitePollMode } from './websiteInquirySource.ts';

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  scopes: string[];
  clientId: string;
  baseUrl: string;
}

export class SanatpishHttpError extends Error {
  status: number;
  data: any;

  constructor(status: number, message: string, data?: any) {
    super(message);
    this.name = 'SanatpishHttpError';
    this.status = status;
    this.data = data;
  }
}

let cachedToken: CachedToken | null = null;
let tokenRefreshPromise: Promise<{
  accessToken: string;
  scopes: string[];
  baseUrl: string;
}> | null = null;

let activePollPromise: Promise<PollSanatpishResult> | null = null;
let pollerIntervalHandle: NodeJS.Timeout | null = null;

export function clearSanatpishTokenCache() {
  cachedToken = null;
  tokenRefreshPromise = null;
}

export function getEffectiveSanatpishCredentials() {
  const db = crmRepo.read();
  const cfg = db.sanatpishConfig;
  const baseUrl = (process.env.SANATPISH_BASE_URL || cfg.baseUrl || 'https://sanatpish.com').replace(
    /\/+$/,
    ''
  );
  const clientId = (process.env.SANATPISH_CLIENT_ID || cfg.clientId || '').trim();
  const clientSecret = (process.env.SANATPISH_CLIENT_SECRET || cfg.clientSecret || '').trim();
  return { baseUrl, clientId, clientSecret };
}

function appendApiAuditLog(entry: {
  direction: 'OUTBOUND_SANATPISH' | 'INBOUND_WEBHOOK' | 'POLLER';
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  outcome: 'success' | 'error' | 'conflict_retry';
  summary: string;
  requestPreview?: unknown;
  responsePreview?: unknown;
}) {
  try {
    crmRepo.update((d) => {
      d.apiAuditLogs.unshift({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: formatPersianDateTime(),
        createdAt: new Date().toISOString(),
        direction: entry.direction,
        method: entry.method,
        path: entry.path,
        statusCode: entry.statusCode,
        durationMs: entry.durationMs,
        outcome: entry.outcome,
        summary: redactSensitiveText(entry.summary, 220),
        requestPreview:
          entry.requestPreview !== undefined ? redactSensitiveText(entry.requestPreview, 320) : undefined,
        responsePreview:
          entry.responsePreview !== undefined ? redactSensitiveText(entry.responsePreview, 320) : undefined,
      });
      if (d.apiAuditLogs.length > 120) {
        d.apiAuditLogs = d.apiAuditLogs.slice(0, 120);
      }
    });
  } catch {
    // Audit logging should never crash main request path
  }
}

export async function getSanatpishAccessToken(forceRefresh = false): Promise<{
  accessToken: string;
  scopes: string[];
  baseUrl: string;
}> {
  const { baseUrl, clientId, clientSecret } = getEffectiveSanatpishCredentials();

  if (!clientId || !clientSecret) {
    throw new Error(
      'مشخصات اتصال سایت (Client ID و Client Secret) هنوز در تنظیمات اتصال سایت یا متغیرهای محیطی سرور وارد نشده است.'
    );
  }

  const check = validateExternalHttpUrl(baseUrl);
  if (!check.valid) {
    throw new Error(`آدرس سایت نامعتبر است: ${check.error}`);
  }

  if (
    !forceRefresh &&
    cachedToken &&
    cachedToken.clientId === clientId &&
    cachedToken.baseUrl === baseUrl &&
    Date.now() < cachedToken.expiresAtMs - 60_000
  ) {
    return {
      accessToken: cachedToken.accessToken,
      scopes: cachedToken.scopes,
      baseUrl,
    };
  }

  if (tokenRefreshPromise) {
    return tokenRefreshPromise;
  }

  tokenRefreshPromise = (async () => {
    const started = Date.now();
    try {
      const res = await fetch(`${baseUrl}/api/v1/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'client_credentials',
        }),
        signal: AbortSignal.timeout(10_000),
      });

      const data = await res.json().catch(() => ({}));
      const durationMs = Date.now() - started;

      if (!res.ok || !data?.access_token) {
        clearSanatpishTokenCache();
        appendApiAuditLog({
          direction: 'OUTBOUND_SANATPISH',
          method: 'POST',
          path: '/api/v1/auth/token',
          statusCode: res.status,
          durationMs,
          outcome: 'error',
          summary: redactSensitiveText(data?.message || `خطا در دریافت توکن OAuth2 (HTTP ${res.status})`),
          responsePreview: data,
        });
        throw new SanatpishHttpError(
          res.status,
          data?.message || `خطا در دریافت توکن از سایت (HTTP ${res.status})`,
          data
        );
      }

      const expiresInSec = Number(data.expires_in) || 900;
      const scopes =
        typeof data.scope === 'string'
          ? data.scope.split(/\s+/).filter(Boolean)
          : Array.isArray(data.scopes)
            ? data.scopes
            : [];

      cachedToken = {
        accessToken: data.access_token,
        expiresAtMs: Date.now() + expiresInSec * 1000,
        scopes,
        clientId,
        baseUrl,
      };

      appendApiAuditLog({
        direction: 'OUTBOUND_SANATPISH',
        method: 'POST',
        path: '/api/v1/auth/token',
        statusCode: res.status,
        durationMs,
        outcome: 'success',
        summary: `توکن OAuth2 با موفقیت دریافت/تمدید شد (${expiresInSec} ثانیه، ${scopes.length} دسترسی)`,
      });

      return { accessToken: data.access_token, scopes, baseUrl };
    } finally {
      tokenRefreshPromise = null;
    }
  })();

  return tokenRefreshPromise;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeBackoffDelayMs(attempt: number, retryAfterHeader?: string | null): number {
  const retrySec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
  if (Number.isFinite(retrySec) && retrySec > 0 && retrySec <= 30) {
    return retrySec * 1000;
  }
  const base = Math.min(8000, 450 * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 250);
  return base + jitter;
}

interface SanatpishFetchOptions extends RequestInit {
  auditDirection?: 'OUTBOUND_SANATPISH' | 'POLLER';
  auditSummary?: string;
}

async function sanatpishFetch<T = any>(
  endpointPath: string,
  options: SanatpishFetchOptions = {}
): Promise<T> {
  const normalizedPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const method = (options.method || 'GET').toUpperCase();
  const auditDirection = options.auditDirection || 'OUTBOUND_SANATPISH';
  const maxAttempts = 3;
  let didRefresh401 = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const started = Date.now();
    const { accessToken, baseUrl } = await getSanatpishAccessToken(false);
    const url = `${baseUrl}${normalizedPath}`;

    try {
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(12_000),
      });

      const durationMs = Date.now() - started;

      if (res.status === 401 && !didRefresh401) {
        didRefresh401 = true;
        await getSanatpishAccessToken(true);
        continue;
      }

      if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts - 1) {
        appendApiAuditLog({
          direction: auditDirection,
          method,
          path: normalizedPath,
          statusCode: res.status,
          durationMs,
          outcome: 'error',
          summary: `پاسخ موقت HTTP ${res.status} — تلاش مجدد با Backoff (${attempt + 1}/${maxAttempts})`,
        });
        await sleep(computeBackoffDelayMs(attempt, res.headers.get('retry-after')));
        continue;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = data?.message || data?.error || `خطای ارتباط با سایت (HTTP ${res.status})`;
        appendApiAuditLog({
          direction: auditDirection,
          method,
          path: normalizedPath,
          statusCode: res.status,
          durationMs,
          outcome: res.status === 409 ? 'conflict_retry' : 'error',
          summary: options.auditSummary ? `${options.auditSummary}: ${errMsg}` : errMsg,
          requestPreview: options.body,
          responsePreview: data,
        });
        throw new SanatpishHttpError(res.status, errMsg, data);
      }

      appendApiAuditLog({
        direction: auditDirection,
        method,
        path: normalizedPath,
        statusCode: res.status,
        durationMs,
        outcome: 'success',
        summary: options.auditSummary || `${method} ${normalizedPath} موفق بود`,
        requestPreview: options.body,
        responsePreview: data,
      });

      return data as T;
    } catch (err: any) {
      if (err instanceof SanatpishHttpError) {
        throw err;
      }
      const durationMs = Date.now() - started;
      if (attempt < maxAttempts - 1) {
        appendApiAuditLog({
          direction: auditDirection,
          method,
          path: normalizedPath,
          statusCode: 0,
          durationMs,
          outcome: 'error',
          summary: `خطای شبکه (${err?.message || 'timeout'}) — تلاش مجدد (${attempt + 1}/${maxAttempts})`,
        });
        await sleep(computeBackoffDelayMs(attempt));
        continue;
      }
      appendApiAuditLog({
        direction: auditDirection,
        method,
        path: normalizedPath,
        statusCode: 0,
        durationMs,
        outcome: 'error',
        summary: `خطای نهایی شبکه: ${err?.message || 'ارتباط با سرور سایت برقرار نشد'}`,
      });
      throw err;
    }
  }

  throw new Error('خطای غیرمنتظره در برقراری ارتباط با sanatpish.com');
}

export async function pingSanatpish() {
  const { scopes, baseUrl } = await getSanatpishAccessToken(true);
  const me = await sanatpishFetch<any>('/api/v1/integrations/me', {
    auditSummary: 'بررسی هویت و دسترسی کلاینت (Ping)',
  });
  const effectiveScopes =
    Array.isArray(me?.client?.scopes) && me.client.scopes.length > 0 ? me.client.scopes : scopes;

  crmRepo.update((d) => {
    d.sanatpishConfig.connectedScopes = effectiveScopes;
    d.sanatpishConfig.lastSyncAt = formatPersianDateTime();
    d.sanatpishConfig.lastSyncStatus = 'success';
    d.sanatpishConfig.lastSyncMessage = `Ping موفق (${me?.client?.name || 'sanatpish'} · ${effectiveScopes.length} دسترسی)`;
  });

  return {
    ok: true,
    baseUrl,
    clientName: me?.client?.name || 'sanatpish',
    clientId: me?.client?.clientId || undefined,
    scopes: effectiveScopes,
    checkedAt: formatPersianDateTime(),
  };
}

export async function testSanatpishConnection() {
  const ping = await pingSanatpish();
  const [customersRes, inquiriesRes, ordersRes, skusRes] = await Promise.all([
    sanatpishFetch<any>('/api/v1/customers?limit=1').catch(() => ({ total: 0 })),
    sanatpishFetch<any>('/api/v1/inquiries?limit=1').catch(() => ({ total: 0 })),
    sanatpishFetch<any>('/api/v1/orders?limit=1').catch(() => ({ total: 0 })),
    sanatpishFetch<any>('/api/v1/catalog/skus?limit=1').catch(() => ({ total: 0 })),
  ]);

  crmRepo.update((d) => {
    d.sanatpishConfig.connectedScopes = ping.scopes;
    d.sanatpishConfig.lastSyncAt = formatPersianDateTime();
    d.sanatpishConfig.lastSyncStatus = 'success';
    d.sanatpishConfig.lastSyncMessage = `اتصال برقرار است (${ping.clientName} · ${skusRes.total || 0} کالا · ${customersRes.total || 0} مشتری · ${inquiriesRes.total || 0} استعلام)`;
  });

  return {
    baseUrl: ping.baseUrl,
    clientName: ping.clientName,
    scopes: ping.scopes,
    stats: {
      skus: Number(skusRes?.total || 0),
      customers: Number(customersRes?.total || 0),
      inquiries: Number(inquiriesRes?.total || 0),
      orders: Number(ordersRes?.total || 0),
    },
  };
}

export async function searchSanatpishCatalog(query: string, limit = 20) {
  const q = query.trim();
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const params = new URLSearchParams({ limit: String(safeLimit) });
  if (q) {
    params.set('search', q);
    params.set('q', q);
  }
  const res = await sanatpishFetch<any>(`/api/v1/catalog/skus?${params.toString()}`, {
    auditSummary: q ? `جستجوی کاتالوگ سایت: «${q}»` : 'دریافت کاتالوگ سایت',
  });
  let skus: any[] = Array.isArray(res?.skus) ? res.skus : [];

  if (q && skus.length > 0) {
    const qLower = q.toLowerCase();
    const filtered = skus.filter(
      (s) =>
        String(s.code || '').toLowerCase().includes(qLower) ||
        String(s.accountingCode || '').toLowerCase().includes(qLower) ||
        String(s.vitrinCode || '').toLowerCase().includes(qLower) ||
        String(s.name || '').toLowerCase().includes(qLower) ||
        String(s.brand || '').toLowerCase().includes(qLower) ||
        String(s.size || '').toLowerCase().includes(qLower) ||
        String(s.model || '').toLowerCase().includes(qLower)
    );
    if (filtered.length > 0) {
      skus = filtered;
    }
  }

  return {
    total: Number(res?.total || skus.length),
    items: skus.slice(0, safeLimit).map((s) => ({
      code: String(s.code || ''),
      accountingCode: s.accountingCode ? String(s.accountingCode) : undefined,
      vitrinCode: s.vitrinCode ? String(s.vitrinCode) : undefined,
      name: String(s.name || s.familyName || s.code || 'کالای صنعتی'),
      size: s.size ? String(s.size) : undefined,
      model: s.model ? String(s.model) : undefined,
      brand: s.brand || s.familyBrand ? String(s.brand || s.familyBrand) : undefined,
      unit: String(s.unit || 'عدد'),
      familyName: s.familyName ? String(s.familyName) : undefined,
      inquiryOnly: Boolean(s.inquiryOnly),
    })),
  };
}

async function fetchAllPaginated<T = any>(
  baseEndpoint: string,
  arrayKey: string,
  auditDirection: 'OUTBOUND_SANATPISH' | 'POLLER',
  maxPages = 15
): Promise<T[]> {
  const limit = 100;
  let offset = 0;
  const collected: T[] = [];

  for (let page = 0; page < maxPages; page++) {
    const sep = baseEndpoint.includes('?') ? '&' : '?';
    const res = await sanatpishFetch<any>(`${baseEndpoint}${sep}limit=${limit}&offset=${offset}`, {
      auditDirection,
      auditSummary: `همگام‌سازی صفحه‌ای ${arrayKey} (صفحه ${page + 1})`,
    });
    const rows: T[] = Array.isArray(res?.[arrayKey]) ? res[arrayKey] : [];
    collected.push(...rows);
    const total = Number(res?.total);
    if (rows.length < limit || (Number.isFinite(total) && collected.length >= total)) {
      break;
    }
    offset += limit;
  }

  return collected;
}

export async function pullSanatpishLiveData() {
  const [customers, inquiries, quotes, orders] = await Promise.all([
    fetchAllPaginated('/api/v1/customers', 'customers', 'OUTBOUND_SANATPISH').catch(() => []),
    fetchAllPaginated('/api/v1/inquiries', 'inquiries', 'OUTBOUND_SANATPISH').catch(() => []),
    fetchAllPaginated('/api/v1/quotes', 'quotes', 'OUTBOUND_SANATPISH').catch(() => []),
    fetchAllPaginated('/api/v1/orders', 'orders', 'OUTBOUND_SANATPISH').catch(() => []),
  ]);

  return { customers, inquiries, quotes, orders };
}

export interface PollSanatpishResult {
  newCustomers: number;
  updatedCustomers: number;
  newInquiries: number;
  updatedInquiries: number;
  updatedOrders: number;
  remoteTotals: {
    customers: number;
    pendingInquiries: number;
    totalFetchedInquiries: number;
    orders: number;
  };
}

function serializeSpecs(value: any): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') {
    try {
      const entries = Object.entries(value)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
      return entries.length > 0 ? entries.join(' · ') : '';
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function mapRemoteInquiryItems(inq: any) {
  const rawItems: any[] = Array.isArray(inq?.items) && inq.items.length > 0
    ? inq.items
    : [
        {
          sku: inq.sku || inq.productCode || '',
          accountingCode: inq.accountingCode,
          vitrinCode: inq.vitrinCode,
          brand: inq.brand,
          size: inq.size,
          model: inq.model,
          technicalSpecs: serializeSpecs(inq.technicalSpecs || inq.specs),
          title: inq.productName || inq.title || inq.subject || 'کالای استعلام‌شده از سایت',
          quantity: Number(inq.quantity) || 1,
          unit: inq.unit || 'عدد',
          unitPrice: Number(inq.unitPrice) || 0,
          note: inq.itemNote || inq.note,
        },
      ];

  return rawItems.map((it: any, idx: number) => {
    const specsParts = [
      serializeSpecs(it.technicalSpecs || it.specs),
      it.model ? `مدل: ${it.model}` : '',
    ].filter(Boolean);
    return {
      id: `pitem-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      sku: String(it.sku || it.productCode || it.code || '').trim(),
      accountingCode: it.accountingCode ? String(it.accountingCode).trim() : undefined,
      vitrinCode: it.vitrinCode ? String(it.vitrinCode).trim() : undefined,
      brand: it.brand || it.familyBrand ? String(it.brand || it.familyBrand).trim() : undefined,
      size: it.size ? String(it.size).trim() : undefined,
      model: it.model ? String(it.model).trim() : undefined,
      technicalSpecs: specsParts.length > 0 ? specsParts.join(' · ') : undefined,
      title: String(it.title || it.productName || it.name || 'کالای درخواستی').trim(),
      quantity: Math.max(1, Number(it.quantity || it.qty) || 1),
      unit: String(it.unit || 'عدد').trim() || 'عدد',
      unitPrice: Math.max(0, Number(it.unitPrice || it.price) || 0),
      discountPercent: Math.min(100, Math.max(0, Number(it.discountPercent) || 0)),
      priceSource: 'sanatpish_catalog' as const,
      note: it.note ? String(it.note) : undefined,
    };
  });
}

export async function pollSanatpishNow(options: {
  fullRecovery?: boolean;
  inquiryOnly?: boolean;
  trigger?: 'poller' | 'manual';
} = {}, dependencies: { readShared?: (cursor?: string) => ReturnType<typeof readAdoptedWebsiteInquiries> } = {}): Promise<PollSanatpishResult> {
  if (activePollPromise) {
    return activePollPromise;
  }

  const trigger = options.trigger || 'poller';
  const auditDirection = trigger === 'poller' ? 'POLLER' : 'OUTBOUND_SANATPISH';

  activePollPromise = (async () => {
    const preDb = crmRepo.read();
    const hadPriorFailures = (preDb.syncState?.consecutiveFailures || 0) > 0;

    crmRepo.update((d) => {
      d.syncState.isCurrentlyPolling = true;
      d.syncState.lastPollAt = formatPersianDateTime();
      d.syncState.stats.totalPolls += 1;
    });

    try {
      // Read every inquiry lifecycle state on every cycle. Pending-only polling
      // strands customer approvals/rejections after the storefront changes their status.
      // The private API supports status=all with pagination and stable IDs.
      // Website inquiries are imported from the shared adopted store whenever it is
      // reachable, without requiring Sepidar/OAuth credentials or the legacy remote
      // inquiry sync. The full directory + orders sweep still requires credentials.
      const sharedSource = usesAdoptedWebsiteInquirySource() || sharedWebsiteInquiryStoreAvailable();
      // On the adopted runtime, website requests already live in the same PostgreSQL
      // database. Read that authoritative source directly; Sepidar/OAuth outages
      // must not delay or hide a customer's website inquiry.
      const credentials = getEffectiveSanatpishCredentials();
      const skipDirectory = sharedSource && options.inquiryOnly === true;
      let directoryWarning = '';
      let nextSharedCursor: string | undefined;
      let sharedSweepCount = 0;
      const loadCustomers = () => fetchAllPaginated<any>('/api/v1/customers', 'customers', auditDirection);
      const [remoteCustomers, mergedInquiries, remoteOrders] = sharedSource
        ? await Promise.all([
            !skipDirectory && credentials.clientId && credentials.clientSecret
              ? loadCustomers().catch(() => {
                  directoryWarning = ' فهرست هویت مشتریان موقتاً در دسترس نبود؛ خود درخواست‌ها وارد شدند.';
                  return [];
                })
              : Promise.resolve([]),
            (async () => {
              // fullRecovery ignores the stored cursor and re-scans from the start so
              // missed inquiries are recovered. Duplicates are prevented by the
              // externalId/externalInquiryId upsert below, so a re-scan is safe.
              const sharedCursor = options.fullRecovery ? undefined : preDb.syncState.lastInquiryCursor;
              const page = await (dependencies.readShared
                ? dependencies.readShared(sharedCursor)
                : transaction(async (client) => {
                    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
                    return readAdoptedWebsiteInquiries(
                      (sql, values) => client.query(sql, values),
                      sharedCursor
                    );
                  }));
              nextSharedCursor = page.nextCursor;
              sharedSweepCount = page.sweepCount;
              return page.inquiries;
            })(),
            !skipDirectory && credentials.clientId && credentials.clientSecret
              ? fetchAllPaginated<any>('/api/v1/orders', 'orders', auditDirection).catch(() => [])
              : Promise.resolve([]),
          ])
        : await Promise.all([
            loadCustomers(),
            fetchAllPaginated<any>('/api/v1/inquiries?status=all', 'inquiries', auditDirection),
            fetchAllPaginated<any>('/api/v1/orders', 'orders', auditDirection).catch(() => []),
          ]);

      const pendingInquiries = mergedInquiries.filter(
        (item) => String(item?.status || '').toLowerCase() === 'pending'
      );

      // Enrich only NEW or revision-changed inquiries with GET /api/v1/inquiries/{id}
      const currentDb = crmRepo.read();
      const enrichedInquiries = new Map<string, any>();
      for (const summaryInq of mergedInquiries) {
        const extId = String(summaryInq.id || summaryInq.code || '').trim();
        if (!extId) continue;
        const existingPf = currentDb.proformas.find(
          (p) =>
            (p.sourceSystem === 'sanatpish' && p.externalId === extId) ||
            p.externalInquiryId === extId
        );
        const remoteRev = Number(summaryInq.revision || summaryInq.externalRevision || 1);
        if (!sharedSource && (!existingPf || remoteRev > (existingPf.externalRevision || 1))) {
          const detailRes = await sanatpishFetch<any>(
            `/api/v1/inquiries/${encodeURIComponent(extId)}`,
            {
              auditDirection,
              auditSummary: `دریافت جزئیات کامل استعلام ${extId}`,
            }
          ).catch(() => null);
          enrichedInquiries.set(extId, detailRes?.inquiry || detailRes?.data || detailRes || summaryInq);
        } else {
          enrichedInquiries.set(extId, summaryInq);
        }
      }

      let newCustomers = 0;
      let updatedCustomers = 0;
      let newInquiries = 0;
      let updatedInquiries = 0;
      let updatedOrders = 0;

      const inquiryOutboxEvents: OutboxEvent[] = [];
      crmRepo.update((d) => {
        const defaultPl = d.priceLists.find((p) => p.isDefault && p.isActive);
        const now = new Date().toISOString();

        // 1. Upsert customers strictly by composite externalId (never merge on phone/name collision)
        for (const rc of remoteCustomers) {
          const extCustomerId = rc?.id ? String(rc.id).trim() : '';
          if (!extCustomerId) continue;

          const phoneNorm = normalizeDigits(String(rc.phone || rc.mobile || ''));
          const existingIdx = d.contacts.findIndex(
            (c) =>
              (c.sourceSystem === 'sanatpish' && c.externalId === extCustomerId) ||
              (c.portalAccount?.portalUserId && c.portalAccount.portalUserId === extCustomerId)
          );

          const requestedGrade=String(rc.priceListId||rc.gradeCode||'').trim();
          const matchedPl=requestedGrade
            ?d.priceLists.find(pl=>pl.isActive&&(pl.id===requestedGrade||pl.code.toUpperCase()===requestedGrade.toUpperCase()))
            :defaultPl;

          if (existingIdx < 0) {
            const creditLimit = Math.max(0, Number(rc.creditLimit) || 0);
            const allowedMethods: PaymentMethodType[] = creditLimit > 0 ? ['cash', 'credit'] : ['cash'];
            const newContact: ContactRecord = {
              id: `cnt-sp-${crypto.randomUUID().slice(0, 8)}`,
              sourceSystem: 'sanatpish',
              externalId: extCustomerId,
              approvedB2B: rc.approvedB2B !== undefined ? Boolean(rc.approvedB2B) : undefined,
              approvalStatus: rc.approvalStatus ? String(rc.approvalStatus) : undefined,
              currentDebt: Number(rc.currentDebt) || 0,
              lastExternalSyncAt: formatPersianDateTime(),
              name: String(rc.name || rc.company || 'مشتری سایت'),
              type: rc.company ? 'company' : 'person',
              companyName: rc.company ? String(rc.company) : undefined,
              mobile: phoneNorm || undefined,
              email: rc.email ? String(rc.email) : undefined,
              city: rc.city ? String(rc.city) : undefined,
              description: rc.notes ? String(rc.notes) : undefined,
              owner: 'وب‌سایت sanatpish.com',
              priceListId: matchedPl?.id,
              gradeCode: matchedPl?.code || (rc.gradeCode?String(rc.gradeCode):undefined),
              paymentProfile: {
                allowedMethods,
                defaultMethod: allowedMethods[0],
                cashDiscountPercent: 0,
                creditLimit,
                creditUsed: Math.max(0, Number(rc.creditUsed) || 0),
                creditTermDays: creditLimit > 0 ? 30 : 0,
                checkLimit: 0,
                checkMaxDays: 0,
                activeChecksCount: 0,
                activeChecksAmount: 0,
              },
              portalAccount: {
                enabled: Boolean(rc.hasLogin || rc.approvedB2B),
                siteUrl: d.sanatpishConfig.baseUrl || 'https://sanatpish.com',
                username: phoneNorm || String(rc.email || extCustomerId),
                portalUserId: extCustomerId,
                status: rc.hasLogin || rc.approvedB2B ? 'active' : 'not_created',
                lastSyncedAt: formatPersianDateTime(),
              },
              createdAtDate: formatPersianDateTime(),
              rawDate: now,
              updatedAt: now,
            };
            d.contacts.unshift(newContact);
            newCustomers += 1;
          } else {
            const prev = d.contacts[existingIdx];
            const next: ContactRecord = {
              ...prev,
              sourceSystem: 'sanatpish',
              externalId: extCustomerId,
              approvedB2B: rc.approvedB2B !== undefined ? Boolean(rc.approvedB2B) : prev.approvedB2B,
              approvalStatus: rc.approvalStatus ? String(rc.approvalStatus) : prev.approvalStatus,
              currentDebt: rc.currentDebt !== undefined ? Number(rc.currentDebt) || 0 : prev.currentDebt,
              paymentProfile: {
                ...prev.paymentProfile,
                creditUsed:
                  rc.creditUsed !== undefined
                    ? Math.max(0, Number(rc.creditUsed) || 0)
                    : prev.paymentProfile.creditUsed,
              },
              portalAccount: {
                ...prev.portalAccount,
                portalUserId: extCustomerId,
                enabled:
                  rc.hasLogin !== undefined || rc.approvedB2B !== undefined
                    ? Boolean(rc.hasLogin || rc.approvedB2B)
                    : prev.portalAccount.enabled,
              },
            };
            // Unchanged directory records keep their timestamps and do not rewrite the entire contacts section.
            if (!isDeepStrictEqual(next, prev)) {
              d.contacts[existingIdx] = { ...next, updatedAt: now, lastExternalSyncAt: formatPersianDateTime(), portalAccount: { ...next.portalAccount, lastSyncedAt: formatPersianDateTime() } };
              updatedCustomers += 1;
            }
          }
        }

        // 2. Idempotent upsert of website inquiries -> ProformaRecord
        for (const [extId, inq] of enrichedInquiries.entries()) {
          const extCustomerId = inq.customerId ? String(inq.customerId).trim() : undefined;
          let matchedContact = extCustomerId
            ? d.contacts.find(
                (c) =>
                  (c.sourceSystem === 'sanatpish' && c.externalId === extCustomerId) ||
                  c.portalAccount?.portalUserId === extCustomerId
              )
            : undefined;

          // If inquiry includes customer info and customerId wasn't in the first customers page, create safely
          if (!matchedContact && extCustomerId) {
            const phoneNorm = normalizeDigits(String(inq.phone || inq.customerPhone || inq.mobile || ''));
            matchedContact = {
              id: `cnt-sp-${crypto.randomUUID().slice(0, 8)}`,
              sourceSystem: 'sanatpish',
              externalId: extCustomerId,
              lastExternalSyncAt: formatPersianDateTime(),
              name: String(inq.customerName || inq.name || inq.company || 'مشتری سایت'),
              type: inq.company || inq.companyName ? 'company' : 'person',
              companyName: inq.company || inq.companyName ? String(inq.company || inq.companyName) : undefined,
              mobile: phoneNorm || undefined,
              owner: 'وب‌سایت sanatpish.com',
              priceListId: defaultPl?.id,
              gradeCode: defaultPl?.code || 'E',
              paymentProfile: {
                allowedMethods: ['cash'],
                defaultMethod: 'cash',
                cashDiscountPercent: 0,
                creditLimit: 0,
                creditUsed: 0,
                creditTermDays: 0,
                checkLimit: 0,
                checkMaxDays: 0,
                activeChecksCount: 0,
                activeChecksAmount: 0,
              },
              portalAccount: {
                enabled: true,
                siteUrl: d.sanatpishConfig.baseUrl || 'https://sanatpish.com',
                username: phoneNorm || extCustomerId,
                portalUserId: extCustomerId,
                status: 'active',
                lastSyncedAt: formatPersianDateTime(),
              },
              createdAtDate: formatPersianDateTime(),
              rawDate: now,
              updatedAt: now,
            };
            d.contacts.unshift(matchedContact);
            newCustomers += 1;
          }

          const existingPfIdx = d.proformas.findIndex(
            (p) =>
              (p.sourceSystem === 'sanatpish' && p.externalId === extId) ||
              p.externalInquiryId === extId
          );
          const remoteRevision = Math.max(1, Number(inq.revision || inq.externalRevision) || 1);

          if (existingPfIdx >= 0) {
            const existingPf = d.proformas[existingPfIdx];
            const remoteStatus = String(inq.status || '').toLowerCase();
            const customerDecisionStatus =
              remoteStatus === 'approved' && ['proforma_sent', 'customer_approved'].includes(existingPf.status)
                ? 'customer_approved'
                : remoteStatus === 'rejected' && !['payment_completed', 'final_invoice_issued'].includes(existingPf.status)
                  ? 'rejected'
                  : undefined;
            let changed = false;

            if (remoteRevision > (existingPf.externalRevision || 1)) {
              existingPf.externalRevision = remoteRevision;
              if (['inquiry_new', 'proforma_draft'].includes(existingPf.status)) {
                const updatedFinancials = computeProformaFinancials({
                  items: mapRemoteInquiryItems(inq),
                  additions: existingPf.additions,
                  discount: existingPf.discount,
                  taxEnabled: existingPf.taxEnabled,
                  taxPercent: existingPf.taxPercent,
                });
                Object.assign(existingPf, updatedFinancials);
              }
              existingPf.updatedAt = now;
              existingPf.timeline.unshift({
                id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                action: `به‌روزرسانی ویرایش استعلام از سایت (Revision #${remoteRevision})`,
                actor: 'همگام‌سازی خودکار سایت',
                timestamp: formatPersianDateTime(),
              });
              changed = true;
            }

            // Customer decisions belong to the same external inquiry; never create
            // a second CRM record and never let a late site event undo a paid/finalized state.
            if (customerDecisionStatus && existingPf.status !== customerDecisionStatus) {
              existingPf.status = customerDecisionStatus;
              existingPf.customerDecidedAt = inq.customerDecisionAt
                ? String(inq.customerDecisionAt)
                : now;
              existingPf.customerDecisionNote = String(inq.customerDecisionNote || inq.decisionNote || '');
              existingPf.updatedAt = now;
              existingPf.timeline.unshift({
                id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                action: customerDecisionStatus === 'customer_approved'
                  ? 'تأیید پیش‌فاکتور توسط مشتری در سایت'
                  : 'رد پیش‌فاکتور توسط مشتری در سایت',
                actor: 'پنل مشتری sanatpish.com',
                timestamp: formatPersianDateTime(),
                details: existingPf.customerDecisionNote || undefined,
              });
              changed = true;
            }

            if (changed) updatedInquiries += 1;
            continue;
          }

          const phoneNorm = normalizeDigits(String(inq.phone || inq.customerPhone || inq.mobile || ''));
          const mappedItems = mapRemoteInquiryItems(inq);
          const financials = computeProformaFinancials({
            items: mappedItems,
            taxEnabled: d.sellerProfile.defaultTaxEnabled,
            taxPercent: d.sellerProfile.defaultTaxPercent,
          });
          const validityDays = 1;
          const serial = d.sellerProfile.nextProformaSerial++;
          const allowedMethods = matchedContact?.paymentProfile?.allowedMethods || ['cash'];
          const pfId = `pf-${crypto.randomUUID().slice(0, 8)}`;

          d.proformas.unshift({
            id: pfId,
            sourceSystem: 'sanatpish',
            externalId: extId,
            externalRevision: remoteRevision,
            proformaSerial: serial,
            externalInquiryId: extId,
            contactId: matchedContact?.id,
            externalCustomerId: extCustomerId,
            assignedExpert: matchedContact?.owner || d.settingsLists?.salesReps?.[0] || 'مدیر فروش',
            source: 'website_sanatpish',
            status: 'inquiry_new',
            issueDateJalali: formatJalaliDate(),
            validUntilJalali: formatJalaliDate(addDaysToDate(validityDays)),
            validityDays,
            buyer: {
              name: String(inq.customerName || inq.name || matchedContact?.name || 'مشتری سایت'),
              companyName: String(inq.company || inq.companyName || matchedContact?.companyName || ''),
              economicCode: matchedContact?.nationalOrEconomicId || '',
              registrationOrNationalNo: matchedContact?.nationalOrEconomicId || '',
              phone: matchedContact?.phone || phoneNorm,
              mobile: phoneNorm || matchedContact?.mobile || '',
              postalCode: '',
              address: matchedContact?.address || '',
            },
            ...financials,
            currency: inq.currency === 'IRR' ? 'IRR' : 'TOMAN',
            salesTermMode:
              allowedMethods.includes('cash') && allowedMethods.length === 1 ? 'cash' : 'non_cash',
            allowedPaymentMethods: allowedMethods,
            notes: '',
            customerRequestNote: String(inq.notes || inq.message || inq.note || inq.description || ''),
            includeStampOnFinalInvoice: false,
            siteResponseStatus: 'not_submitted',
            timeline: [
              {
                id: `tl-${Date.now()}`,
                action: `دریافت استعلام جدید از سایت sanatpish.com (Rev #${remoteRevision})`,
                actor: 'همگام‌سازی خودکار سایت',
                timestamp: formatPersianDateTime(),
                details: `${financials.items.length} قلم کالا دریافت شد`,
              },
            ],
            createdAt: inq.createdAt ? String(inq.createdAt) : now,
            updatedAt: now,
          });

          // Publish inquiry→proforma event via transactional outbox (same DB transaction).
          inquiryOutboxEvents.push(buildOutboxEvent({
            eventType: 'proforma_created',
            aggregateType: 'proforma',
            aggregateId: pfId,
            payload: {
              proformaId: pfId,
              proformaSerial: serial,
              status: 'inquiry_new',
              buyerName: String(inq.customerName || inq.name || matchedContact?.name || 'مشتری سایت'),
              payableAmount: financials.payableAmount,
              currency: inq.currency === 'IRR' ? 'IRR' : 'TOMAN',
              source: 'website_sanatpish',
              createdAt: inq.createdAt ? String(inq.createdAt) : now,
            },
            correlationId: extId,
          }));

          if (matchedContact) {
            appendCustomerEventInDb(d, {
              contactId: matchedContact.id,
              externalCustomerId: extCustomerId,
              eventType: 'inquiry',
              title: `ثبت استعلام جدید #${serial} از سایت`,
              details: `${financials.items.length} قلم کالا · شناسه استعلام: ${extId}`,
              actor: 'وب‌سایت sanatpish.com',
              sourceSystem: 'sanatpish',
              relatedProformaId: pfId,
              externalEventId: `sp-inq-${extId}`,
            });
          }

          newInquiries += 1;
        }

        // 3. Reconcile paid website orders linked to CRM proformas
        for (const ord of remoteOrders) {
          const ordStatus = String(ord.status || ord.paymentStatus || '').toLowerCase();
          const isPaid =
            ord.paid === true ||
            ['paid', 'completed', 'settled', 'payment_completed'].includes(ordStatus);
          if (!isPaid) continue;

          const pf = d.proformas.find(
            (p) =>
              (ord.proformaId && p.id === ord.proformaId) ||
              (ord.inquiryId && (p.externalInquiryId === String(ord.inquiryId) || p.externalId === String(ord.inquiryId))) ||
              (ord.quoteId && p.externalQuoteId === String(ord.quoteId)) ||
              (ord.id && p.externalOrderId === String(ord.id))
          );
          if (pf && ['proforma_sent', 'customer_approved'].includes(pf.status)) {
            const transitionErr = validateProformaStatusTransition(pf.status as any, 'payment_completed');
            if (transitionErr) {
              // Skip this payment completion; invalid transition
              continue;
            }
            pf.status = 'payment_completed';
            // Publish payment_completed event via transactional outbox (same DB transaction).
            inquiryOutboxEvents.push(buildOutboxEvent({
              eventType: 'proforma_payment_completed',
              aggregateType: 'proforma',
              aggregateId: pf.id,
              payload: {
                proformaId: pf.id,
                proformaSerial: pf.proformaSerial,
                status: 'payment_completed',
                buyerName: pf.buyer?.name || pf.buyer?.companyName || '',
                payableAmount: pf.payableAmount,
                currency: pf.currency,
                paidAmount: pf.paidAmount,
                paidAt: pf.paidAt,
                source: 'website_sanatpish',
                externalOrderId: String(ord.id || ord.orderNumber || ''),
              },
              correlationId: pf.externalInquiryId ?? undefined,
            }));
            pf.externalOrderId = String(ord.id || ord.orderNumber || '');
            pf.paidAmount = Number(ord.total || ord.amount) || pf.payableAmount;
            pf.paidAt = formatPersianDateTime();
            pf.paymentReference = String(ord.trackingCode || ord.reference || ord.id || '');
            pf.updatedAt = now;
            pf.timeline.unshift({
              id: `tl-${Date.now()}`,
              action: 'تایید پرداخت از سفارش سایت',
              actor: 'sanatpish.com',
              timestamp: formatPersianDateTime(),
              details: `سفارش ${pf.externalOrderId} تسویه شد`,
            });

            if (pf.contactId) {
              appendCustomerEventInDb(d, {
                contactId: pf.contactId,
                externalCustomerId: pf.externalCustomerId,
                eventType: 'payment',
                title: `تایید پرداخت سفارش سایت (${pf.externalOrderId})`,
                details: `مبلغ: ${(pf.paidAmount || pf.payableAmount).toLocaleString('en-US')} ${pf.currency}`,
                actor: 'وب‌سایت sanatpish.com',
                sourceSystem: 'sanatpish',
                relatedProformaId: pf.id,
                externalEventId: `sp-ord-paid-${pf.externalOrderId}`,
              });
            }

            updatedOrders += 1;
          }
        }

        // Update syncState & sanatpishConfig
        d.syncState.isCurrentlyPolling = false;
        d.syncState.lastSuccessfulPollAt = formatPersianDateTime();
        d.syncState.lastSuccessfulPollIso = now;
        if (hadPriorFailures) {
          d.syncState.lastRecoveryAt = formatPersianDateTime();
        }
        d.syncState.consecutiveFailures = 0;
        if (!skipDirectory) d.syncState.lastError = directoryWarning.trim() || undefined;
        d.syncState.stats.newCustomersImported += newCustomers;
        d.syncState.stats.newInquiriesImported += newInquiries;
        if (sharedSource) {
          d.syncState.lastInquiryCursor = nextSharedCursor;
        } else if (mergedInquiries[0]?.id) {
          d.syncState.lastInquiryCursor = String(mergedInquiries[0].id);
        }

        d.sanatpishConfig.lastSyncAt = formatPersianDateTime();
        d.sanatpishConfig.lastSyncStatus = 'success';
        d.sanatpishConfig.lastSyncMessage = `همگام‌سازی موفق: ${newInquiries} استعلام جدید، ${newCustomers} مشتری جدید، ${updatedOrders} پرداخت جدید (در انتظار پاسخ در سایت: ${pendingInquiries.length})`;
        return inquiryOutboxEvents;
      });

      return {
        newCustomers,
        updatedCustomers,
        newInquiries,
        updatedInquiries,
        updatedOrders,
        remoteTotals: {
          customers: remoteCustomers.length,
          pendingInquiries: pendingInquiries.length,
          totalFetchedInquiries: mergedInquiries.length,
          orders: remoteOrders.length,
        },
      };
    } catch (err: any) {
      const msg = redactSensitiveText(err?.message || 'خطا در همگام‌سازی با سایت sanatpish.com', 240);
      crmRepo.update((d) => {
        d.syncState.isCurrentlyPolling = false;
        d.syncState.consecutiveFailures += 1;
        d.syncState.lastError = msg;
        d.sanatpishConfig.lastSyncAt = formatPersianDateTime();
        d.sanatpishConfig.lastSyncStatus = 'error';
        d.sanatpishConfig.lastSyncMessage = msg;
      });
      throw err;
    } finally {
      activePollPromise = null;
    }
  })();

  return activePollPromise;
}

export function startSanatpishBackgroundPoller(
  runWithSnapshot: <T>(operation: () => Promise<T> | T) => Promise<T> = async (operation) => await operation(),
) {
  if (pollerIntervalHandle) return;

  let running = false;
  let queuedInquiry = false;
  let queuedSweep = false;
  let firstInquiryTick = true;
  const runTick = async (inquiryOnly = false) => {
    if (running) {
      if (inquiryOnly) queuedInquiry = true;
      else queuedSweep = true;
      return;
    }
    running = true;
    try {
      const sharedSource = usesAdoptedWebsiteInquirySource();
      // Commit direct intake first, independently of any remote network calls.
      // Even if the optional directory sync is paused or credentials are absent,
      // a signed-in request (including an active administrator's own request)
      // must reach the CRM without a manual refresh.
      if (sharedSource) {
        await runWithSnapshot(async () => {
          // The first poller tick performs a full adoption scan so inquiries
          // committed while the CRM was offline are recovered automatically and
          // without duplicates (upsert keyed on externalId / externalInquiryId).
          await pollSanatpishNow({
            trigger: 'poller',
            inquiryOnly: true,
            fullRecovery: firstInquiryTick,
          });
          firstInquiryTick = false;
        });
      }
      if (!sharedSource || (!inquiryOnly && !queuedInquiry)) {
        await runWithSnapshot(async () => {
          const db = crmRepo.read();
          const creds = getEffectiveSanatpishCredentials();
          const mode = websitePollMode(sharedSource, inquiryOnly, db.syncState, Boolean(creds.clientId && creds.clientSecret));
          if (mode !== 'full') return;
          await pollSanatpishNow({ trigger: 'poller', inquiryOnly: false });
        });
      }
    } catch (error) {
      // The next durable sweep recovers missed events and failed imports.
      // A rolled-back background transaction cannot retain its error state;
      // keep a redacted operational log instead of silently swallowing it.
      console.warn('CRM_WEBSITE_INQUIRY_SYNC_FAILED', redactSensitiveText(error instanceof Error ? error.message : String(error), 240));
    } finally {
      running = false;
      // Coalesce bursts while a prior transaction is still committing.
      if (queuedInquiry || queuedSweep) {
        const nextInquiryOnly = queuedInquiry && !queuedSweep;
        queuedInquiry = false;
        queuedSweep = false;
        void runTick(nextInquiryOnly);
      }
    }
  };

  // LISTEN callbacks run outside HTTP request context. Use the same awaited
  // transaction boundary as periodic sweeps, without fetching full directories.
  startAdoptedWebsiteInquiryListener(() => { void runTick(true); });

  setTimeout(() => {
    void runTick();
  }, 2_000);

  pollerIntervalHandle = setInterval(() => {
    void runTick();
  }, 15_000);
}

export async function submitInquiryResponse(proformaId: string): Promise<{
  hadConflict: boolean;
  remoteData: any;
  submittedRevision: number;
}> {
  const db = crmRepo.read();
  const proforma = db.proformas.find((p) => p.id === proformaId);
  if (!proforma) {
    throw new Error('پیش‌فاکتور مورد نظر یافت نشد.');
  }

  if (proforma.currency !== 'TOMAN' && proforma.currency !== 'IRR') {
    throw new Error('واحد پول پیش‌فاکتور مشخص نیست؛ ارسال پاسخ قیمت متوقف شد.');
  }

  const extInquiryId = proforma.externalInquiryId || proforma.externalId;
  if (!extInquiryId) {
    throw new Error('این پیش‌فاکتور به هیچ شناسه استعلامی در سایت متصل نیست.');
  }

  let currentRevision = Math.max(1, Number(proforma.externalRevision) || 1);
  let hadConflict = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    const payload = {
      expectedRevision: currentRevision,
      validityDays: 1,
      currency: proforma.currency,
      note: proforma.notes || '',
      externalReference: `PF-${proforma.proformaSerial}`,
      items: proforma.items.map((it) => ({
        productCode: it.sku || it.accountingCode || it.vitrinCode || it.id,
        unitPrice: Math.round(Number(it.unitPrice) || 0),
        discountPercent: Math.min(100, Math.max(0, Number(it.discountPercent) || 0)),
      })),
    };

    try {
      const remoteData = await sanatpishFetch<any>(
        `/api/v1/inquiries/${encodeURIComponent(extInquiryId)}/response`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
          auditSummary: `ارسال پاسخ قیمت استعلام ${extInquiryId} (Rev #${currentRevision})`,
        }
      );

      const confirmedRevision = Number(remoteData?.inquiry?.revision || remoteData?.revision) || currentRevision;
      const remoteQuoteId = remoteData?.quote?.id || remoteData?.quoteId || undefined;

      crmRepo.update((d) => {
        const idx = d.proformas.findIndex((p) => p.id === proformaId);
        if (idx >= 0) {
          d.proformas[idx].externalRevision = confirmedRevision;
          if (remoteQuoteId) d.proformas[idx].externalQuoteId = String(remoteQuoteId);
          const priceValidityDate = remoteData?.inquiry?.priceValidityDate || remoteData?.quote?.validUntil;
          if (typeof priceValidityDate === 'string' && Number.isFinite(Date.parse(priceValidityDate))) {
            d.proformas[idx].priceValidityDate = new Date(priceValidityDate).toISOString();
          }
          d.proformas[idx].validityDays = 1;
          d.proformas[idx].siteResponseSubmittedAt = formatPersianDateTime();
          d.proformas[idx].siteResponseStatus = hadConflict ? 'conflict_retried' : 'submitted';
          d.proformas[idx].siteResponseMessage = hadConflict
            ? `پاسخ قیمت با رفع خودکار تعارض ویرایش (Rev #${confirmedRevision}) در سایت ثبت شد.`
            : `پاسخ قیمت پیش‌فاکتور #${d.proformas[idx].proformaSerial} در سایت sanatpish.com ثبت شد.`;
          if (hadConflict) {
            d.syncState.stats.conflictsRecovered += 1;
          }
        }
      });

      return { hadConflict, remoteData, submittedRevision: confirmedRevision };
    } catch (err: any) {
      if (err instanceof SanatpishHttpError && err.status === 409 && attempt < 2) {
        hadConflict = true;
        const latest = await sanatpishFetch<any>(
          `/api/v1/inquiries/${encodeURIComponent(extInquiryId)}`,
          {
            auditSummary: `دریافت ویرایش جدید پس از خطای 409 برای استعلام ${extInquiryId}`,
          }
        ).catch(() => null);
        const latestRev = Number(
          latest?.inquiry?.revision || latest?.data?.revision || latest?.revision
        );
        currentRevision = Number.isFinite(latestRev) && latestRev > currentRevision
          ? latestRev
          : currentRevision + 1;

        crmRepo.update((d) => {
          const idx = d.proformas.findIndex((p) => p.id === proformaId);
          if (idx >= 0) {
            d.proformas[idx].externalRevision = currentRevision;
            d.proformas[idx].timeline.unshift({
              id: `tl-${Date.now()}`,
              action: `تشخیص تغییر ویرایش استعلام (409) و بازخوانی Revision #${currentRevision}`,
              actor: 'سیستم هماهنگی CRM',
              timestamp: formatPersianDateTime(),
            });
          }
        });
        continue;
      }

      crmRepo.update((d) => {
        const idx = d.proformas.findIndex((p) => p.id === proformaId);
        if (idx >= 0) {
          d.proformas[idx].siteResponseStatus = 'error';
          d.proformas[idx].siteResponseMessage = err?.message || 'خطا در ثبت پاسخ قیمت در سایت';
        }
      });
      throw err;
    }
  }

  throw new Error('تکرار خطای تعارض ویرایش (409) هنگام ارسال پاسخ قیمت به سایت.');
}

export async function pushCustomerToSanatpish(contactId: string) {
  const db = crmRepo.read();
  const contact = db.contacts.find((c) => c.id === contactId);
  if (!contact) {
    throw new Error('مشتری مورد نظر در CRM یافت نشد.');
  }
  const externalId = contact.externalId || contact.portalAccount?.portalUserId || '';
  if (!externalId || (!externalId.startsWith('crm:') && !externalId.startsWith('profile:'))) {
    throw new Error(
      'ارسال مستقیم به سایت فقط برای مشتریانی با شناسه معتبر سایت (شروع با crm: یا profile:) امکان‌پذیر است.'
    );
  }

  const payload = {
    gradeCode: contact.gradeCode,
    priceListId: contact.priceListId,
    creditLimit: contact.paymentProfile?.creditLimit || 0,
    approvedB2B: contact.approvedB2B ?? contact.portalAccount?.enabled ?? false,
    approvalStatus: contact.approvalStatus || (contact.portalAccount?.enabled ? 'approved' : 'pending'),
    notes: contact.paymentProfile?.notes || contact.description || '',
  };

  const result = await sanatpishFetch<any>(
    `/api/v1/customers/${encodeURIComponent(externalId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
      auditSummary: `به‌روزرسانی وضعیت تجاری مشتری ${contact.name} (${externalId}) در سایت`,
    }
  );

  crmRepo.update((d) => {
    const idx = d.contacts.findIndex((c) => c.id === contactId);
    if (idx >= 0) {
      d.contacts[idx].lastExternalSyncAt = formatPersianDateTime();
      d.contacts[idx].portalAccount.lastSyncedAt = formatPersianDateTime();
      appendCustomerEventInDb(d, {
        contactId,
        externalCustomerId: externalId,
        eventType: 'correspondence',
        title: 'همگام‌سازی گرید و شرایط اعتباری با پنل سایت',
        details: `گرید: ${contact.gradeCode} · سقف اعتبار: ${(contact.paymentProfile?.creditLimit || 0).toLocaleString('en-US')}`,
        actor: 'تیم فروش CRM',
        sourceSystem: 'crm',
      });
    }
  });

  return result;
}
