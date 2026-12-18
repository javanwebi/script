import { resolveIntegrationCustomerKey } from './privateIntegrationResourcesApi';

type PortalIdentity = Awaited<ReturnType<typeof import('../../api/portal').getPortalIdentity>>;
type Sql = { query(sql: string, values?: any[]): Promise<{ rows: Record<string, unknown>[] }> };
type FetchLike = typeof fetch;
type ApiResult = { status: number; body: Record<string, unknown> };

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
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike },
): Promise<ApiResult> {
  let customerKey: string;
  try {
    customerKey = await resolvePortalCrmCustomerKey(identity, options.sql);
  } catch (error) {
    const status = Number((error as { status?: number }).status || 503);
    const code = String((error as { code?: string }).code || 'CUSTOMER_OPERATIONS_UNAVAILABLE');
    return { status, body: { success: false, code } };
  }
  const config = configuredCrmOrigin(options.env || process.env);
  if (!config) return { status: 503, body: { success: false, code: 'CUSTOMER_OPERATIONS_NOT_CONFIGURED' } };
  const url = `${config.origin}/api/v1/portal/customer/${encodeURIComponent(customerKey)}/operations`;
  try {
    const response = await (options.fetch || fetch)(url, {
      method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(9000),
      headers: { Accept: 'application/json', 'x-api-key': config.key },
    });
    if (response.status === 404) return { status: 200, body: { success: true, state: 'unlinked', orders: [], shipments: [] } };
    if (response.status === 409) return { status: 409, body: { success: false, code: 'CUSTOMER_OWNERSHIP_AMBIGUOUS' } };
    if (!response.ok) return { status: 502, body: { success: false, code: response.status === 401 || response.status === 403 ? 'CUSTOMER_OPERATIONS_AUTH_FAILED' : 'CUSTOMER_OPERATIONS_UNAVAILABLE' } };
    const result = await response.json() as any;
    const data = result?.data;
    if (!result?.ok || data?.customerKey !== customerKey || !Array.isArray(data.orders) || !Array.isArray(data.shipments))
      return { status: 502, body: { success: false, code: 'CUSTOMER_OPERATIONS_RESPONSE_INVALID' } };
    return { status: 200, body: { success: true, state: data.orders.length ? 'ready' : 'empty', orders: data.orders, shipments: data.shipments } };
  } catch {
    return { status: 502, body: { success: false, code: 'CUSTOMER_OPERATIONS_DISCONNECTED' } };
  }
}

export async function customerPortalOperationsApi(
  identity: PortalIdentity,
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike },
) {
  return loadCustomerPortalOperations(identity, options);
}
