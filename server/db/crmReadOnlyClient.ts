type TokenResponse = { access_token: string; token_type: 'Bearer'; expires_in: number; scope: string };
type ApiEnvelope<T> = { ok: boolean; source?: 'sepidar'; readOnly?: true; data: T; code?: string };
type SepidarPage<T> = { items: T[]; total: number; limit: number; offset: number; asOf: string };

export class CrmReadOnlyApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

let tokenCache: { value: string; expiresAt: number } | null = null;

function config() {
  const baseUrl = String(process.env.CRM_SITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const clientId = String(process.env.SANATPISH_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.SANATPISH_CLIENT_SECRET || '');
  if (!baseUrl || !clientId || clientSecret.length < 32) return null;
  let parsed: URL;
  try { parsed = new URL(baseUrl); } catch { return null; }
  if (parsed.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(parsed.hostname)) return null;
  return { baseUrl, clientId, clientSecret };
}

async function getAccessToken(force = false): Promise<string> {
  const cfg = config();
  if (!cfg) throw new CrmReadOnlyApiError(503,'CRM_SITE_BRIDGE_NOT_CONFIGURED','اتصال امن وب‌سایت به CRM تنظیم نشده است.');
  if (!force && tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.value;
  const response = await fetch(cfg.baseUrl + '/api/v1/site/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(cfg.clientId + ':' + cfg.clientSecret).toString('base64'),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ grant_type: 'client_credentials', scope: 'catalog:read prices:read stock:read documents:read customers:read' }),
    signal: AbortSignal.timeout(12_000),
  });
  const body = await response.json().catch(() => ({})) as Partial<TokenResponse> & { code?: string };
  if (!response.ok || !body.access_token || !body.expires_in) {
    throw new CrmReadOnlyApiError(response.status || 503,body.code || 'CRM_SITE_TOKEN_FAILED','دریافت توکن امن CRM ناموفق بود.');
  }
  tokenCache = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in) * 1000 };
  return tokenCache.value;
}

async function crmRead<T>(path: string, retried = false): Promise<T> {
  const cfg = config();
  if (!cfg) throw new CrmReadOnlyApiError(503,'CRM_SITE_BRIDGE_NOT_CONFIGURED','اتصال امن وب‌سایت به CRM تنظیم نشده است.');
  const token = await getAccessToken(retried);
  const response = await fetch(cfg.baseUrl + path, {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (response.status === 401 && !retried) {
    tokenCache = null;
    return crmRead<T>(path,true);
  }
  const body = await response.json().catch(() => ({})) as ApiEnvelope<T> & { error?: string };
  if (!response.ok || body.ok !== true || body.source !== 'sepidar' || body.readOnly !== true) {
    throw new CrmReadOnlyApiError(response.status || 502,body.code || 'CRM_SEPIDAR_READ_FAILED',body.error || 'دریافت اطلاعات خواندنی سپیدار ناموفق بود.');
  }
  return body.data;
}

/** Server-only client. Never import this module from browser code. */
export const crmReadOnlyClient = {
  listProducts: (query = '', limit = 50, offset = 0) =>
    crmRead<SepidarPage<any>>('/api/v1/site/catalog/products?q=' + encodeURIComponent(query) + '&limit=' + encodeURIComponent(String(limit)) + '&offset=' + encodeURIComponent(String(offset))),
  listCustomerPrices: (websiteCustomerKey: string, query = '', limit = 50, offset = 0) =>
    crmRead<SepidarPage<any>>('/api/v1/site/customers/' + encodeURIComponent(websiteCustomerKey) + '/catalog/prices?q=' + encodeURIComponent(query) + '&limit=' + encodeURIComponent(String(limit)) + '&offset=' + encodeURIComponent(String(offset))),
  getCommercialProduct: (sku: string, websiteCustomerKey: string) =>
    crmRead<any>('/api/v1/site/customers/' + encodeURIComponent(websiteCustomerKey) + '/catalog/products/' + encodeURIComponent(sku) + '/commercial'),
  getCustomerPrice: (sku: string, websiteCustomerKey: string) =>
    crmRead<any>('/api/v1/site/customers/' + encodeURIComponent(websiteCustomerKey) + '/catalog/products/' + encodeURIComponent(sku) + '/price'),
  getStock: (sku: string, warehouseCode?: string) =>
    crmRead<any>('/api/v1/site/catalog/products/' + encodeURIComponent(sku) + '/stock' + (warehouseCode ? '?warehouseCode=' + encodeURIComponent(warehouseCode) : '')),
  listProformas: (websiteCustomerKey: string, limit = 50, offset = 0) =>
    crmRead<SepidarPage<any>>('/api/v1/site/customers/' + encodeURIComponent(websiteCustomerKey) + '/documents/proformas?limit=' + encodeURIComponent(String(limit)) + '&offset=' + encodeURIComponent(String(offset))),
  listInvoices: (websiteCustomerKey: string, limit = 50, offset = 0) =>
    crmRead<SepidarPage<any>>('/api/v1/site/customers/' + encodeURIComponent(websiteCustomerKey) + '/documents/invoices?limit=' + encodeURIComponent(String(limit)) + '&offset=' + encodeURIComponent(String(offset))),
  getProforma: (websiteCustomerKey: string, documentId: string) =>
    crmRead<any>('/api/v1/site/customers/' + encodeURIComponent(websiteCustomerKey) + '/documents/proformas/' + encodeURIComponent(documentId)),
  getInvoice: (websiteCustomerKey: string, documentId: string) =>
    crmRead<any>('/api/v1/site/customers/' + encodeURIComponent(websiteCustomerKey) + '/documents/invoices/' + encodeURIComponent(documentId)),
};
