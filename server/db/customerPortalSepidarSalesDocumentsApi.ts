import { resolvePortalCrmCustomerKey } from './customerPortalOperationsApi';

type Sql = { query(sql: string, values?: any[]): Promise<{ rows: Record<string, unknown>[] }> };
type FetchLike = typeof fetch;
type PortalIdentity = {
  admin?: boolean;
  staff?: boolean;
  user?: { authUserId?: string; mustChangePassword?: boolean; active?: boolean; dbRole?: string } | null;
};
type ApiResult = { status: number; body: Record<string, unknown> };

function crmConfig(env: NodeJS.ProcessEnv) {
  const raw = env.CRM_PORTAL_API_BASE_URL?.trim();
  const key = env.CRM_WEBSITE_API_KEY?.trim();
  if (!raw || !key || key.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return { origin: url.origin, key };
  } catch { return null; }
}

export async function loadCustomerPortalSepidarSalesDocuments(
  identity: PortalIdentity,
  input: { page?: unknown; pageSize?: unknown } = {},
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike },
): Promise<ApiResult> {
  let customerKey: string;
  try {
    customerKey = await resolvePortalCrmCustomerKey(identity as any, options.sql);
  } catch (error) {
    return { status: Number((error as any)?.status || 503), body: { success: false, code: String((error as any)?.code || 'CUSTOMER_SESSION_REQUIRED') } };
  }
  const pageRaw = Number(input.page ?? 1);
  const sizeRaw = Number(input.pageSize ?? 50);
  const page = Number.isSafeInteger(pageRaw) && pageRaw > 0 ? Math.min(pageRaw, 100000) : 1;
  const pageSize = Number.isSafeInteger(sizeRaw) && sizeRaw > 0 ? Math.min(sizeRaw, 50) : 50;
  const config = crmConfig(options.env || process.env);
  if (!config) return { status: 503, body: { success: false, code: 'CUSTOMER_SEPIDAR_DOCUMENTS_NOT_CONFIGURED' } };
  try {
    const url = new URL(`/api/v1/portal/customer/${encodeURIComponent(customerKey)}/sepidar-sales-documents`, config.origin);
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', String(pageSize));
    const response = await (options.fetch || fetch)(url, {
      method: 'GET', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', 'x-api-key': config.key },
    });
    if (response.status === 404) return { status: 200, body: { success: true, status: 'not_linked', records: [], total: 0, page, pageSize, hasMore: false } };
    if (response.status === 409) return { status: 409, body: { success: false, code: 'CUSTOMER_LINK_AMBIGUOUS' } };
    if (!response.ok) return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_DOCUMENTS_UNAVAILABLE' } };
    const result = await response.json() as any;
    const records = result?.data?.records;
    const total = Number(result?.data?.total);
    if (!result?.ok || result?.data?.customerKey !== customerKey || !['ok','not_configured','not_linked','identity_unverified'].includes(result?.data?.status) || !Array.isArray(records) || typeof result?.data?.hasMore !== 'boolean' ||
        records.length > pageSize || !Number.isSafeInteger(total) || total < 0 || result.data.hasMore !== (page * pageSize < total) ||
        !records.every((row: any) => row && typeof row.id === 'string' && row.id.length <= 260 &&
          typeof row.documentNumber === 'string' && row.documentNumber.length <= 120 &&
          ['quotations','invoices', 'returnedInvoices'].includes(row.resource) &&
          typeof row.resourceLabel === 'string' && row.resourceLabel.length <= 40 &&
          typeof row.documentDate === 'string' &&
          ['amount', 'baseAmount', 'discount', 'addition', 'tax', 'duty'].every((key: string) =>
            row[key] === null || row[key] === undefined || (typeof row[key] === 'number' && Number.isFinite(row[key]))) &&
          Array.isArray(row.items) && row.items.length <= 500 &&
          row.items.every((item: any) => item && typeof item.title === 'string' && item.title.length <= 240 &&
            typeof item.quantity === 'number' && Number.isFinite(item.quantity) && Math.abs(item.quantity) <= 1_000_000_000_000))) {
      return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_DOCUMENTS_RESPONSE_INVALID' } };
    }
    return { status: 200, body: { success: true, status: result.data.status, records, total, page, pageSize, hasMore: result.data.hasMore } };
  } catch {
    return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_DOCUMENTS_DISCONNECTED' } };
  }
}
