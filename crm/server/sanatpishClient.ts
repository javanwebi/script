import crypto from 'crypto';
import {
  appendCustomerEventInDb,
  ContactRecord,
  crmRepo,
  formatPersianDateTime,
  redactSensitiveText,
  UnifiedInquiryRecord,
} from './db.ts';
import { normalizeDigits, validateExternalHttpUrl } from './security.ts';
import type { SepidarCommercialDocument } from './sepidarReadOnly.ts';
import { parseQuotePaymentPolicy, sameQuotePaymentPolicy, type QuotePaymentPolicy } from './quotePaymentPolicy.ts';
import { runWithPostgresCrmSnapshot } from './postgresRuntime.ts';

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

export async function publishSepidarProformaToSanatpish(
  inquiryExternalId: string,
  document: SepidarCommercialDocument,
  paymentPolicy: QuotePaymentPolicy,
): Promise<{ duplicate: boolean; remoteData: any }> {
  if (!parseQuotePaymentPolicy(paymentPolicy)) throw new Error('شرایط پرداخت CRM معتبر نیست.');
  const inquiryId = String(inquiryExternalId || '').trim();
  if (!inquiryId || inquiryId.length > 120) throw new Error('شناسه استعلام سایت برای اتصال سند سپیدار معتبر نیست.');
  if (!document || !document.id || !document.number || document.relatedInquiryReference !== inquiryId)
    throw new Error('سند سپیدار باید شناسه استعلام متناظر دقیق داشته باشد.');

  const readInquiry = async () => sanatpishFetch<any>(`/api/v1/inquiries/${encodeURIComponent(inquiryId)}`, {
    auditSummary: 'خواندن نسخه استعلام پیش از اتصال سند سپیدار',
  });
  const attach = async (expectedRevision: number) => sanatpishFetch<any>(
    `/api/v1/inquiries/${encodeURIComponent(inquiryId)}/sepidar-document`,
    {
      method: 'POST',
      body: JSON.stringify({
        expectedRevision,
        paymentPolicy,
        document: { ...document, source: 'sepidar', type: 'proforma', relatedInquiryReference: inquiryId },
      }),
      auditSummary: 'اتصال مرجع پیش‌فاکتور فقط‌خواندنی سپیدار به استعلام سایت',
    },
  );

  const current = await readInquiry();
  const currentInquiry = current?.inquiry || current?.data || current;
  if (currentInquiry?.sepidarDocument?.id === document.id && sameQuotePaymentPolicy(currentInquiry.crmPaymentPolicy, paymentPolicy)) {
    return { duplicate: true, remoteData: current };
  }
  const expectedRevision = Math.max(1, Number(currentInquiry?.revision) || 1);
  try {
    return { duplicate: false, remoteData: await attach(expectedRevision) };
  } catch (error) {
    if (!(error instanceof SanatpishHttpError) || error.status !== 409) throw error;
    const refreshed = await readInquiry();
    const refreshedInquiry = refreshed?.inquiry || refreshed?.data || refreshed;
    if (refreshedInquiry?.sepidarDocument?.id === document.id && sameQuotePaymentPolicy(refreshedInquiry.crmPaymentPolicy, paymentPolicy)) {
      return { duplicate: true, remoteData: refreshed };
    }
    // Do not overwrite another operator's concurrent offer or customer decision.
    throw error;
  }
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
  const [customers, inquiries] = await Promise.all([
    fetchAllPaginated('/api/v1/customers', 'customers', 'OUTBOUND_SANATPISH').catch(() => []),
    fetchAllPaginated('/api/v1/inquiries', 'inquiries', 'OUTBOUND_SANATPISH').catch(() => []),
  ]);
  // Official products, prices, stock, proformas and invoices are not pulled
  // from the website; they belong to the Sepidar read-only integration.
  return { customers, inquiries, quotes: [], orders: [] };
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
          technicalSpecs: inq.technicalSpecs || inq.specs,
          title: inq.productName || inq.title || inq.subject || 'کالای استعلام‌شده از سایت',
          quantity: Number(inq.quantity) || 1,
          unit: inq.unit || 'عدد',
          note: inq.itemNote || inq.note,
        },
      ];

  return rawItems.map((it: any, idx: number) => {
    const specsParts = [
      it.technicalSpecs || it.specs || '',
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
      // Website inquiries contain requested quantities only. Never trust
      // client-submitted prices, stock or discount as commercial truth.
      unitPrice: 0,
      discountPercent: 0,
      totalPrice: 0,
      priceSource: 'sepidar' as const,
      note: it.note ? String(it.note) : undefined,
    };
  });
}

export async function pollSanatpishNow(options: {
  fullRecovery?: boolean;
  trigger?: 'poller' | 'manual';
} = {}): Promise<PollSanatpishResult> {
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
      const [remoteCustomers, mergedInquiries] = await Promise.all([
        fetchAllPaginated<any>('/api/v1/customers', 'customers', auditDirection),
        // Read every status so customer decisions and Sepidar document references
        // flow back into the CRM, not just newly pending requests.
        fetchAllPaginated<any>('/api/v1/inquiries?status=all', 'inquiries', auditDirection),
      ]);

      // Enrich only NEW or revision-changed inquiries with GET /api/v1/inquiries/{id}
      const currentDb = crmRepo.read();
      const enrichedInquiries = new Map<string, any>();
      for (const summaryInq of mergedInquiries) {
        const extId = String(summaryInq.id || summaryInq.code || '').trim();
        if (!extId) continue;
        const existingInquiry = currentDb.inquiries.find(
          (item) => item.sourceSystem === 'sanatpish' && item.externalId === extId
        );
        const remoteRev = Number(summaryInq.revision || summaryInq.externalRevision || 1);
        if (!existingInquiry || remoteRev > (existingInquiry.revision || 1)) {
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

      crmRepo.update((d) => {
        const now = new Date().toISOString();

        // 1. Import only customer identity/profile data from the website.
        // Price list, credit, balances and payment terms belong to Sepidar and
        // are never copied from the website or defaulted in CRM.
        for (const rc of remoteCustomers) {
          const extCustomerId = rc?.id ? String(rc.id).trim() : '';
          if (!extCustomerId) continue;
          const phoneNorm = normalizeDigits(String(rc.phone || rc.mobile || ''));
          const existingIdx = d.contacts.findIndex((c) =>
            (c.sourceSystem === 'sanatpish' && c.externalId === extCustomerId) ||
            (rc.authUserId && c.portalAccount?.portalUserId && c.portalAccount.portalUserId === String(rc.authUserId))
          );
          if (existingIdx < 0) {
            const newContact: ContactRecord = {
              id: 'cnt-sp-' + crypto.randomUUID(),
              sourceSystem: 'sanatpish',
              externalId: extCustomerId,
              approvedB2B: rc.approvedB2B !== undefined ? Boolean(rc.approvedB2B) : undefined,
              approvalStatus: rc.approvalStatus ? String(rc.approvalStatus) : undefined,
              lastExternalSyncAt: formatPersianDateTime(),
              name: String(rc.name || rc.company || 'مشتری سایت'),
              type: rc.company ? 'company' : 'person',
              companyName: rc.company ? String(rc.company) : undefined,
              mobile: phoneNorm || undefined,
              email: rc.email ? String(rc.email) : undefined,
              city: rc.city ? String(rc.city) : undefined,
              description: rc.notes ? String(rc.notes) : undefined,
              owner: 'وب‌سایت sanatpish.com',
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
              portalAccount: {
                enabled: Boolean(rc.hasLogin),
                siteUrl: d.sanatpishConfig.baseUrl || 'https://sanatpish.com',
                username: phoneNorm || String(rc.email || extCustomerId),
                portalUserId: rc.authUserId ? String(rc.authUserId) : undefined,
                status: rc.hasLogin ? 'active' : 'not_created',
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
            d.contacts[existingIdx] = {
              ...prev,
              sourceSystem: 'sanatpish',
              externalId: extCustomerId,
              name: rc.name ? String(rc.name) : prev.name,
              companyName: rc.company ? String(rc.company) : prev.companyName,
              mobile: phoneNorm || prev.mobile,
              email: rc.email ? String(rc.email) : prev.email,
              city: rc.city ? String(rc.city) : prev.city,
              approvedB2B: rc.approvedB2B !== undefined ? Boolean(rc.approvedB2B) : prev.approvedB2B,
              approvalStatus: rc.approvalStatus ? String(rc.approvalStatus) : prev.approvalStatus,
              lastExternalSyncAt: formatPersianDateTime(),
              portalAccount: {
                ...prev.portalAccount,
                portalUserId: rc.authUserId ? String(rc.authUserId) : prev.portalAccount.portalUserId,
                enabled: rc.hasLogin !== undefined ? Boolean(rc.hasLogin) : prev.portalAccount.enabled,
                status: rc.hasLogin === true ? 'active' : rc.hasLogin === false ? 'not_created' : prev.portalAccount.status,
                lastSyncedAt: formatPersianDateTime(),
              },
              updatedAt: now,
            };
            updatedCustomers += 1;
          }
        }

        // 2. Idempotent upsert of website requests into the CRM inquiry inbox.
        // An inquiry is not a proforma: it carries quantities/specifications
        // only. Official prices, stock and documents are read from Sepidar.
        for (const [extId, inq] of enrichedInquiries.entries()) {
          const extCustomerId = inq.customerId ? String(inq.customerId).trim() : undefined;
          const matchedContact = extCustomerId
            ? d.contacts.find((c) =>
                (c.sourceSystem === 'sanatpish' && c.externalId === extCustomerId) ||
                c.portalAccount?.portalUserId === extCustomerId
              )
            : undefined;
          const phoneNorm = normalizeDigits(String(inq.phone || inq.customerPhone || inq.mobile || ''));
          const mappedItems = mapRemoteInquiryItems(inq);
          const remoteStatus = String(inq.status || 'pending');
          const crmStatus: UnifiedInquiryRecord['status'] = remoteStatus === 'pending' ? 'new'
            : remoteStatus === 'reviewing' ? 'reviewing'
            : ['answered','quoted','approved','rejected'].includes(remoteStatus) ? (inq.sepidarDocument ? 'proforma_ready' : 'pricing')
            : remoteStatus === 'converted_to_order' ? 'converted'
            : remoteStatus === 'expired' ? 'cancelled'
            : 'new';
          const sepidarDocument = inq.sepidarDocument && typeof inq.sepidarDocument === 'object' ? inq.sepidarDocument : null;
          const remoteRevision = Math.max(1, Number(inq.revision || inq.externalRevision) || 1);
          const existingIdx = d.inquiries.findIndex((item) =>
            (item.sourceSystem === 'sanatpish' && item.externalId === extId) ||
            item.dedupeKey === 'sanatpish.inquiry:' + extId
          );
          if (existingIdx >= 0) {
            const existing = d.inquiries[existingIdx];
            if (remoteRevision > (existing.revision || 1)) {
              existing.customerName = String(inq.customerName || inq.name || matchedContact?.name || existing.customerName);
              existing.companyName = String(inq.company || inq.companyName || matchedContact?.companyName || existing.companyName || '') || undefined;
              existing.phone = phoneNorm || existing.phone;
              existing.items = mappedItems;
              existing.status = crmStatus;
              existing.customerDecision = inq.customerDecision === 'accepted' || inq.customerDecision === 'rejected' ? inq.customerDecision : existing.customerDecision;
              existing.customerDecisionAt = inq.customerDecisionAt ? String(inq.customerDecisionAt) : existing.customerDecisionAt;
              existing.sepidarDocumentId = sepidarDocument?.id ? String(sepidarDocument.id) : existing.sepidarDocumentId;
              existing.sepidarDocumentNumber = sepidarDocument?.number ? String(sepidarDocument.number) : existing.sepidarDocumentNumber;
              existing.sepidarPdfUrl = sepidarDocument?.pdfUrl ? String(sepidarDocument.pdfUrl) : existing.sepidarPdfUrl;
              existing.sepidarDocumentSyncedAt = sepidarDocument?.asOf ? String(sepidarDocument.asOf) : existing.sepidarDocumentSyncedAt;
              existing.notes = String(inq.message || inq.note || inq.description || existing.notes || '');
              existing.revision = remoteRevision;
              existing.updatedAt = now;
              existing.history.unshift({
                id: 'hist-' + crypto.randomUUID(),
                action: 'به‌روزرسانی درخواست مشتری از وب‌سایت',
                actor: 'همگام‌سازی خودکار سایت',
                timestamp: formatPersianDateTime(),
                note: 'ویرایش ' + remoteRevision + '؛ بدون تغییر قیمت یا سند حسابداری',
              });
              updatedInquiries += 1;
            }
            continue;
          }

          const createdAt = inq.createdAt && Number.isFinite(Date.parse(String(inq.createdAt)))
            ? String(inq.createdAt)
            : now;
          const slaDeadlineAt = new Date(Date.parse(createdAt) + 4 * 60 * 60 * 1000).toISOString();
          const inquiry: UnifiedInquiryRecord = {
            id: 'inq-' + crypto.randomUUID(),
            code: String(inq.code || ('WEB-' + extId.slice(-16))),
            sourceSystem: 'sanatpish',
            externalId: extId,
            dedupeKey: 'sanatpish.inquiry:' + extId,
            channel: 'website_sanatpish',
            contactId: matchedContact?.id,
            customerName: String(inq.customerName || inq.name || inq.company || matchedContact?.name || 'مشتری سایت'),
            companyName: String(inq.company || inq.companyName || matchedContact?.companyName || '') || undefined,
            phone: phoneNorm || matchedContact?.mobile || matchedContact?.phone || undefined,
            assignedExpert: matchedContact?.owner || 'مدیر فروش',
            priority: 'normal',
            status: crmStatus,
            customerDecision: inq.customerDecision === 'accepted' || inq.customerDecision === 'rejected' ? inq.customerDecision : undefined,
            customerDecisionAt: inq.customerDecisionAt ? String(inq.customerDecisionAt) : undefined,
            sepidarDocumentId: sepidarDocument?.id ? String(sepidarDocument.id) : undefined,
            sepidarDocumentNumber: sepidarDocument?.number ? String(sepidarDocument.number) : undefined,
            sepidarPdfUrl: sepidarDocument?.pdfUrl ? String(sepidarDocument.pdfUrl) : undefined,
            sepidarDocumentSyncedAt: sepidarDocument?.asOf ? String(sepidarDocument.asOf) : undefined,
            items: mappedItems,
            notes: String(inq.message || inq.note || inq.description || ''),
            slaDeadlineAt,
            history: [{
              id: 'hist-' + crypto.randomUUID(),
              action: 'دریافت درخواست از وب‌سایت؛ در انتظار بررسی CRM و استعلام سپیدار',
              actor: 'وب‌سایت sanatpish.com',
              timestamp: formatPersianDateTime(),
              note: mappedItems.length + ' قلم درخواست؛ قیمت و موجودی در CRM محاسبه نمی‌شود.',
            }],
            createdBy: 'وب‌سایت sanatpish.com',
            createdAt,
            updatedAt: now,
            revision: remoteRevision,
          };
          d.inquiries.unshift(inquiry);
          if (matchedContact) {
            appendCustomerEventInDb(d, {
              contactId: matchedContact.id,
              externalCustomerId: extCustomerId,
              eventType: 'inquiry',
              title: 'درخواست جدید ' + inquiry.code + ' از سایت',
              details: mappedItems.length + ' قلم؛ در انتظار دریافت پیش‌فاکتور از سپیدار',
              actor: 'وب‌سایت sanatpish.com',
              sourceSystem: 'sanatpish',
              externalEventId: 'sp-inq-' + extId,
            });
          }
          newInquiries += 1;
        }

        // Update syncState & sanatpishConfig
        d.syncState.isCurrentlyPolling = false;
        d.syncState.lastSuccessfulPollAt = formatPersianDateTime();
        d.syncState.lastSuccessfulPollIso = now;
        if (hadPriorFailures) {
          d.syncState.lastRecoveryAt = formatPersianDateTime();
        }
        d.syncState.consecutiveFailures = 0;
        d.syncState.lastError = undefined;
        d.syncState.stats.newCustomersImported += newCustomers;
        d.syncState.stats.newInquiriesImported += newInquiries;
        if (mergedInquiries[0]?.id) {
          d.syncState.lastInquiryCursor = String(mergedInquiries[0].id);
        }

        d.sanatpishConfig.lastSyncAt = formatPersianDateTime();
        d.sanatpishConfig.lastSyncStatus = 'success';
        d.sanatpishConfig.lastSyncMessage = `همگام‌سازی موفق: ${newInquiries} درخواست جدید، ${updatedInquiries} درخواست به‌روزشده، ${newCustomers} مشتری جدید؛ قیمت و اسناد رسمی از سپیدار خوانده می‌شوند.`;
      });

      return {
        newCustomers,
        updatedCustomers,
        newInquiries,
        updatedInquiries,
        updatedOrders,
        remoteTotals: {
          customers: remoteCustomers.length,
          pendingInquiries: mergedInquiries.filter((item: any) => ['pending','reviewing'].includes(String(item.status || 'pending'))).length,
          totalFetchedInquiries: mergedInquiries.length,
          orders: 0,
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

export function startSanatpishBackgroundPoller() {
  if (pollerIntervalHandle) return;

  const runTick = async () => {
    const run = async () => {
      try {
        const db = crmRepo.read();
        if (!db.syncState?.pollingEnabled || db.syncState?.isPaused) return;
        const creds = getEffectiveSanatpishCredentials();
        if (!creds.clientId || !creds.clientSecret) return;
        await pollSanatpishNow({ trigger: 'poller' });
      } catch {
        // Errors are persisted inside syncState & apiAuditLogs
      }
    };

    if (process.env.CRM_RUNTIME_BACKEND === 'postgres') {
      await runWithPostgresCrmSnapshot(run);
    } else {
      await run();
    }
  };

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

  const extInquiryId = proforma.externalInquiryId || proforma.externalId;
  if (!extInquiryId) {
    throw new Error('این پیش‌فاکتور به هیچ شناسه استعلامی در سایت متصل نیست.');
  }

  let currentRevision = Math.max(1, Number(proforma.externalRevision) || 1);
  let hadConflict = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    const payload = {
      expectedRevision: currentRevision,
      validityDays: proforma.validityDays,
      currency: proforma.currency || 'TOMAN',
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
    approvedB2B: contact.approvedB2B ?? false,
    approvalStatus: contact.approvalStatus || 'pending',
    notes: contact.description || '',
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
        title: 'همگام‌سازی وضعیت همکاری و اطلاعات CRM با سایت',
        details: `وضعیت همکاری: ${contact.approvalStatus || 'pending'}`,
        actor: 'تیم فروش CRM',
        sourceSystem: 'crm',
      });
    }
  });

  return result;
}
