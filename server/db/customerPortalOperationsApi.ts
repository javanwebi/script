import { resolveIntegrationCustomerKey } from './privateIntegrationResourcesApi';

type PortalIdentity = Awaited<ReturnType<typeof import('../../api/portal').getPortalIdentity>>;
type Sql = { query(sql: string, values?: any[]): Promise<{ rows: Record<string, unknown>[] }> };
type FetchLike = typeof fetch;
type ApiResult = { status: number; body: Record<string, unknown> };
type OperationQuery = { resource: 'orders' | 'shipments'; page: number; pageSize: number; q: string; status: string; sort: 'recent' | 'oldest' | 'number' };

export async function resolvePortalCrmCustomerKey(identity: PortalIdentity, sql: Sql): Promise<string> {
  const user = identity.user;
  if (!user) throw Object.assign(new Error('PORTAL_SESSION_REQUIRED'), { status: 401, code: 'PORTAL_SESSION_REQUIRED' });
  if (identity.admin || identity.staff || user.mustChangePassword === true || user.active === false ||
      !['client', 'club', 'agency'].includes(String(user.dbRole || '')))
    throw Object.assign(new Error('CUSTOMER_SESSION_REQUIRED'), { status: 403, code: 'CUSTOMER_SESSION_REQUIRED' });
  const authUserId = typeof user.authUserId === 'string' ? user.authUserId : '';
  if (!authUserId) throw Object.assign(new Error('PORTAL_CUSTOMER_ID_UNAVAILABLE'), { status: 403, code: 'PORTAL_CUSTOMER_ID_UNAVAILABLE' });
  // Reuse the private integration API's exact crm:/profile: identity mapping.
  return resolveIntegrationCustomerKey(authUserId, sql);
}

function configuredCrmOrigin(env: NodeJS.ProcessEnv) {
  const raw = env.CRM_PORTAL_API_BASE_URL?.trim();
  const key = env.CRM_WEBSITE_API_KEY?.trim();
  if (!raw || !key || key.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return { origin: url.origin, key };
  } catch { return null; }
}

export async function loadCustomerPortalOperations(
  identity: PortalIdentity,
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike; query?: Partial<OperationQuery> },
): Promise<ApiResult> {
  let customerKey: string;
  try {
    customerKey = await resolvePortalCrmCustomerKey(identity, options.sql);
  } catch (error) {
    const status = Number((error as { status?: number }).status || 503);
    const code = String((error as { code?: string }).code || 'CUSTOMER_OPERATIONS_UNAVAILABLE');
    return { status, body: { success: false, code } };
  }
  const query: OperationQuery = {
    resource: options.query?.resource || 'orders',
    page: options.query?.page ?? 1,
    pageSize: options.query?.pageSize ?? 20,
    q: options.query?.q?.trim() || '',
    status: options.query?.status?.trim() || '',
    sort: options.query?.sort || 'recent',
  };
  if (!['orders', 'shipments'].includes(query.resource) || !Number.isSafeInteger(query.page) || query.page < 1 || query.page > 100000 ||
      !Number.isSafeInteger(query.pageSize) || query.pageSize < 1 || query.pageSize > 50 || query.q.length > 120 || query.status.length > 40 ||
      !['recent', 'oldest', 'number'].includes(query.sort))
    return { status: 400, body: { success: false, code: 'CUSTOMER_OPERATIONS_QUERY_INVALID' } };
  const config = configuredCrmOrigin(options.env || process.env);
  if (!config) return { status: 503, body: { success: false, code: 'CUSTOMER_OPERATIONS_NOT_CONFIGURED' } };
  const url = new URL(`/api/v1/portal/customer/${encodeURIComponent(customerKey)}/operations`, config.origin);
  for (const [key, value] of Object.entries(query)) if (value !== '' || key === 'resource') url.searchParams.set(key, String(value));
  const validString = (value: unknown, max = 240) => typeof value === 'string' && value.length <= max;
  const validNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const nullableString = (value: unknown, max = 240) => value === null || validString(value, max);
  const validOrder = (row: any) => row && typeof row === 'object' &&
    validString(row.externalOrderId, 180) && row.externalOrderId.length > 0 && validString(row.orderNumber, 80) &&
    validString(row.status, 40) && validString(row.financialStatus, 40) && validString(row.paymentMethod, 40) &&
    validNumber(row.payableAmount) && (row.currency === undefined || row.currency === null || validString(row.currency, 16)) &&
    validString(row.supplyStatus, 40) && validString(row.shippingStatus, 40) && validString(row.updatedAt, 80) &&
    Array.isArray(row.items) && row.items.length <= 100 && row.items.every((item: any) => item && validString(item.sku, 120) && validString(item.title, 240) &&
      validNumber(item.quantity) && validNumber(item.suppliedQuantity) && validNumber(item.shippedQuantity) && validString(item.supplyStatus, 40)) &&
    ['requestedDeliveryDate', 'agreedDeliveryDate', 'actualDeliveryDate', 'proformaId', 'proformaStatus', 'invoiceNumber', 'invoiceDate']
      .every(key => nullableString(row[key], 120)) &&
    (row.proformaSerial === null || Number.isSafeInteger(row.proformaSerial) && row.proformaSerial >= 0) && validString(row.nextAction, 500);
  const validShipment = (row: any) => row && typeof row === 'object' && validString(row.id, 120) && validString(row.code, 80) &&
    validString(row.externalOrderId, 180) && validString(row.orderNumber, 80) && validString(row.method, 40) &&
    validString(row.status, 40) && typeof row.isPartial === 'boolean' && validString(row.createdAt, 80) && Number.isFinite(Date.parse(row.createdAt)) && validString(row.updatedAt, 80) && Array.isArray(row.items) &&
    row.items.length <= 100 && row.items.every((item: any) => item && validString(item.sku, 120) && validString(item.title, 240) && validNumber(item.quantity)) &&
    ['carrierName', 'trackingCode', 'delayReason', 'requestedDeliveryDate', 'agreedDeliveryDate', 'actualDeliveredDate']
      .every(key => nullableString(row[key], 500));
  try {
    const response = await (options.fetch || fetch)(url, {
      method: 'GET', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(9000),
      headers: { Accept: 'application/json', 'x-api-key': config.key },
    });
    if (response.status === 404) return { status: 200, body: { success: true, state: 'unlinked', resource: query.resource, page: query.page, pageSize: query.pageSize, total: 0, records: [] } };
    if (response.status === 409) return { status: 409, body: { success: false, code: 'CUSTOMER_OWNERSHIP_AMBIGUOUS' } };
    if (!response.ok) return { status: 502, body: { success: false, code: response.status === 401 || response.status === 403 ? 'CUSTOMER_OPERATIONS_AUTH_FAILED' : 'CUSTOMER_OPERATIONS_UNAVAILABLE' } };
    const result = await response.json() as any;
    const data = result?.data;
    const recordValidator = query.resource === 'orders' ? validOrder : validShipment;
    if (!result?.ok || data?.customerKey !== customerKey || data?.resource !== query.resource || data?.page !== query.page ||
        data?.pageSize !== query.pageSize || !Number.isSafeInteger(data?.total) || data.total < 0 || !Array.isArray(data.records) ||
        data.records.length > query.pageSize || !data.records.every(recordValidator))
      return { status: 502, body: { success: false, code: 'CUSTOMER_OPERATIONS_RESPONSE_INVALID' } };
    const ids = data.records.map((record: any) => query.resource === 'orders' ? record.externalOrderId : record.id);
    if (new Set(ids).size !== ids.length) return { status: 502, body: { success: false, code: 'CUSTOMER_OPERATIONS_RESPONSE_INVALID' } };
    return { status: 200, body: { success: true, state: data.total ? 'ready' : 'empty', resource: data.resource,
      page: data.page, pageSize: data.pageSize, total: data.total, records: data.records } };
  } catch {
    return { status: 502, body: { success: false, code: 'CUSTOMER_OPERATIONS_DISCONNECTED' } };
  }
}

export async function customerPortalOperationsApi(
  identity: PortalIdentity,
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike; query?: Partial<OperationQuery> },
) {
  return loadCustomerPortalOperations(identity, options);
}
