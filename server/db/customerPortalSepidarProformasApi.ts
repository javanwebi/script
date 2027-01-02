import { resolvePortalCrmCustomerKey } from './customerPortalOperationsApi';

type Sql = { query(sql: string, values?: any[]): Promise<{ rows: Record<string, unknown>[] }> };
type FetchLike = typeof fetch;
type PortalIdentity = {
  admin?: boolean;
  staff?: boolean;
  user?: {
    authUserId?: string;
    mustChangePassword?: boolean;
    active?: boolean;
    dbRole?: string;
  } | null;
};
type ApiResult = { status: number; body: Record<string, unknown> };

function crmConfig(env: NodeJS.ProcessEnv) {
  const raw = env.CRM_PORTAL_API_BASE_URL?.trim();
  const key = env.CRM_WEBSITE_API_KEY?.trim();
  if (!raw || !key || key.length > 4096) return null;
  try {
    const url = new URL(raw);
    const localTestOrigin = env.NODE_ENV === 'test' && url.protocol === 'http:' &&
      ['127.0.0.1', 'localhost'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !localTestOrigin) || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return { origin: url.origin, key };
  } catch { return null; }
}

async function resolveCustomerKey(identity: PortalIdentity, sql: Sql) {
  return resolvePortalCrmCustomerKey(identity as any, sql);
}

export async function issueCustomerPortalRealtimeTicket(
  identity:PortalIdentity,
  options:{sql:Sql;env?:NodeJS.ProcessEnv;fetch?:FetchLike},
):Promise<ApiResult>{
  let customerKey:string;
  try{customerKey=await resolveCustomerKey(identity,options.sql);}
  catch(error){return {status:Number((error as any)?.status||503),body:{success:false,code:String((error as any)?.code||'CUSTOMER_SESSION_REQUIRED')}};}
  const config=crmConfig(options.env||process.env);
  if(!config)return {status:503,body:{success:false,code:'CUSTOMER_SEPIDAR_PROFORMAS_NOT_CONFIGURED'}};
  try{
    const url=new URL(`/api/v1/portal/customer/${encodeURIComponent(customerKey)}/realtime-ticket`,config.origin);
    const response=await (options.fetch||fetch)(url,{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000),
      headers:{Accept:'application/json','Content-Type':'application/json','x-api-key':config.key},body:'{}'});
    const result=await response.json().catch(()=>null) as any;
    if(!response.ok||!result?.ok||typeof result.ticket!=='string'||!/^wsp-[0-9a-f-]{36}$/.test(result.ticket)||
       !Number.isSafeInteger(result.expiresInMs)||result.expiresInMs<1000||result.expiresInMs>300000)
      return {status:response.status===409?409:response.status===404?404:502,body:{success:false,code:String(result?.code||'CUSTOMER_REALTIME_TICKET_UNAVAILABLE')}};
    return {status:200,body:{success:true,ticket:result.ticket,expiresInMs:result.expiresInMs}};
  }catch{return {status:502,body:{success:false,code:'CUSTOMER_REALTIME_TICKET_DISCONNECTED'}};}
}

export async function loadCustomerPortalSepidarProformas(
  identity: PortalIdentity,
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike },
): Promise<ApiResult> {
  let customerKey: string;
  try {
    customerKey = await resolveCustomerKey(identity, options.sql);
  } catch (error) {
    return { status: Number((error as any)?.status || 503), body: { success: false, code: String((error as any)?.code || 'CUSTOMER_SESSION_REQUIRED') } };
  }
  const config = crmConfig(options.env || process.env);
  if (!config) return { status: 503, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMAS_NOT_CONFIGURED' } };
  try {
    const url = new URL(`/api/v1/portal/customer/${encodeURIComponent(customerKey)}/sepidar-proformas`, config.origin);
    const response = await (options.fetch || fetch)(url, {
      method: 'GET', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', 'x-api-key': config.key },
    });
    if (response.status === 404) return { status: 200, body: { success: true, records: [], total: 0 } };
    if (response.status === 409) return { status: 409, body: { success: false, code: 'CUSTOMER_LINK_AMBIGUOUS' } };
    if (!response.ok) return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMAS_UNAVAILABLE' } };
    const result = await response.json() as any;
    const records = result?.data?.records;
    if (!result?.ok || result?.data?.customerKey !== customerKey || !Array.isArray(records) || records.length > 200 ||
        !records.every((row:any) => row && typeof row.id === 'string' && row.id.length <= 240 &&
          typeof row.documentNumber === 'string' && row.documentNumber.length <= 120 &&
          (row.currencyTitle === null || row.currencyTitle === undefined || (typeof row.currencyTitle === 'string' && row.currencyTitle.length <= 80)) &&
          typeof row.status === 'string' && ['sent','viewed','approved','rejected','revision_requested'].includes(row.status) &&
          (row.sentAt === null || row.sentAt === undefined || (typeof row.sentAt === 'string' && Number.isFinite(Date.parse(row.sentAt)))) &&
          (row.expiresAt === null || row.expiresAt === undefined || (typeof row.expiresAt === 'string' && Number.isFinite(Date.parse(row.expiresAt)))) &&
          (row.expired === undefined || typeof row.expired === 'boolean') &&
          (row.pdfAvailable === undefined || typeof row.pdfAvailable === 'boolean') &&
          ['amount','baseAmount','discount','addition','tax','duty'].every((key:string) => row[key] === null || row[key] === undefined || (typeof row[key] === 'number' && Number.isFinite(row[key]))) &&
          Array.isArray(row.items) && row.items.length <= 500 &&
          row.items.every((item:any) => item && typeof item.title === 'string' && item.title.length <= 240 &&
            typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity >= 0)))
      return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMAS_RESPONSE_INVALID' } };
    return { status: 200, body: { success: true, records, total: Number(result.data.total || records.length) } };
  } catch {
    return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMAS_DISCONNECTED' } };
  }
}

export async function markCustomerPortalSepidarProformaViewed(
  identity: PortalIdentity,
  input: { externalDocumentId: unknown },
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike },
): Promise<ApiResult> {
  const externalDocumentId = String(input.externalDocumentId || '');
  if (!/^\d{1,15}$/.test(externalDocumentId))
    return { status: 400, body: { success: false, code: 'SEPIDAR_PROFORMA_ID_INVALID' } };
  let customerKey: string;
  try {
    customerKey = await resolveCustomerKey(identity, options.sql);
  } catch (error) {
    return { status: Number((error as any)?.status || 503), body: { success: false, code: String((error as any)?.code || 'CUSTOMER_SESSION_REQUIRED') } };
  }
  const config = crmConfig(options.env || process.env);
  if (!config) return { status: 503, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMAS_NOT_CONFIGURED' } };
  try {
    const url = new URL(`/api/v1/portal/customer/${encodeURIComponent(customerKey)}/sepidar-proformas/${externalDocumentId}/viewed`, config.origin);
    const response = await (options.fetch || fetch)(url, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-api-key': config.key },
      body: '{}',
    });
    const result = await response.json().catch(() => null) as any;
    if (!response.ok || !result?.ok)
      return { status: response.status === 404 ? 404 : response.status === 409 ? 409 : 502,
        body: { success: false, code: String(result?.code || 'CUSTOMER_SEPIDAR_PROFORMA_VIEW_FAILED') } };
    return { status: 200, body: { success: true, status: result.data?.status, deduplicated: result.data?.deduplicated === true } };
  } catch {
    return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMA_VIEW_DISCONNECTED' } };
  }
}

export async function submitCustomerPortalSepidarProformaAction(
  identity: PortalIdentity,
  input: { externalDocumentId: unknown; decision: unknown; note?: unknown },
  options: { sql: Sql; env?: NodeJS.ProcessEnv; fetch?: FetchLike },
): Promise<ApiResult> {
  const externalDocumentId = String(input.externalDocumentId || '');
  const decision = input.decision;
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (!/^\d{1,15}$/.test(externalDocumentId) || !['approve','reject','revise'].includes(String(decision)) ||
      note.length > 1000 || (['reject','revise'].includes(String(decision)) && !note))
    return { status: 400, body: { success: false, code: 'SEPIDAR_PROFORMA_ACTION_INVALID' } };
  let customerKey: string;
  try {
    customerKey = await resolveCustomerKey(identity, options.sql);
  } catch (error) {
    return { status: Number((error as any)?.status || 503), body: { success: false, code: String((error as any)?.code || 'CUSTOMER_SESSION_REQUIRED') } };
  }
  const config = crmConfig(options.env || process.env);
  if (!config) return { status: 503, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMAS_NOT_CONFIGURED' } };
  try {
    const url = new URL(`/api/v1/portal/customer/${encodeURIComponent(customerKey)}/sepidar-proformas/${externalDocumentId}/action`, config.origin);
    const response = await (options.fetch || fetch)(url, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-api-key': config.key },
      body: JSON.stringify({ action: decision, note }),
    });
    const result = await response.json().catch(() => null) as any;
    if (!response.ok || !result?.ok)
      return { status: response.status === 404 ? 404 : response.status === 409 ? 409 : 502,
        body: { success: false, code: String(result?.code || 'CUSTOMER_SEPIDAR_PROFORMA_ACTION_FAILED') } };
    return { status: 200, body: { success: true, status: result.data?.status, deduplicated: result.data?.deduplicated === true } };
  } catch {
    return { status: 502, body: { success: false, code: 'CUSTOMER_SEPIDAR_PROFORMA_ACTION_DISCONNECTED' } };
  }
}
