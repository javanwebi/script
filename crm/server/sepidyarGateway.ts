/**
 * Isolated Sepidyar gateway transport. Not the native Sepidar v101 protocol.
 * No production route or durable synchronization is enabled by this module.
 * API contract: https://docs.sepidyar.me/ (v1), and indexed legacy endpoints.
 */
export class SepidyarGatewayError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

const v1Reads = {
  customers: ['/api/v1/Party/Get', {query:'party', type:1, take:10, skip:0}],
  products: ['/api/v1/Item/Get', {query:'ItemStockPrice', take:10, skip:0}],
  prices: ['/api/v1/PriceNoteItem/Get', {take:10, skip:0}],
  stock: ['/api/v1/ItemStockSummary/Get', {take:10, skip:0}],
  warehouses: ['/api/v1/Stock/Get', {take:10, skip:0}],
} as const;

// Legacy docs expose an opaque token in JSON, rather than a Bearer JWT.
// Limit legacy verification to the explicitly paginated customer endpoint.
const legacyReads = {
  customers: ['/api/GetPartyPartyPhonePartyAddress', {entites:'', search:''}],
} as const;

type Resource = keyof typeof v1Reads;
type Config = Readonly<{
  origin: string;
  protocol: 'gateway-v1' | 'legacy';
  apiKeyHeader: 'x-api-key' | 'api-key';
}>;

export function readSepidyarGatewayConfig(env: NodeJS.ProcessEnv): Config | null {
  if (env.CRM_SEPIDYAR_GATEWAY_PROBE !== '1') return null;
  try {
    const url = new URL(env.CRM_SEPIDYAR_GATEWAY_ORIGIN ?? '');
    const protocol = env.CRM_SEPIDYAR_GATEWAY_PROTOCOL;
    const apiKeyHeader = env.CRM_SEPIDYAR_GATEWAY_KEY_HEADER;
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && url.origin === 'http://78.39.83.109:8585')) || url.username || url.password || url.pathname !== '/' ||
        url.search || url.hash || (protocol !== 'gateway-v1' && protocol !== 'legacy') ||
        (apiKeyHeader !== 'x-api-key' && apiKeyHeader !== 'api-key')) throw Error();
    // Header and protocol must be confirmed by the operator; never guess or fall back.
    return Object.freeze({origin:url.origin,protocol,apiKeyHeader});
  } catch { throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_CONFIG_INVALID'); }
}

function credential(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    /^[\x21-\x7e]+$/.test(value);
}

/**
 * Probe one explicitly documented read operation using a pre-issued credential.
 * No arbitrary URL, body, HTTP verb, redirects, write operation or secret output.
 * A successful JSON response is only a transport result, not a verified mapping.
 */
export async function probeSepidyarGateway(
  env: NodeJS.ProcessEnv,
  resource: unknown,
  credentials: {loginToken?: unknown; apiKey?: unknown},
  request: typeof fetch = fetch,
): Promise<{resource: Resource; responseShape: 'array' | 'object'; itemCount: number | null; customers?: Array<{partyId:number;code:string|null;name:string;lastName:string;phone:string|null;email:string|null;address:string|null}>}> {
  const cfg = readSepidyarGatewayConfig(env);
  if (!cfg) throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_DISABLED');
  const routes = cfg.protocol === 'gateway-v1' ? v1Reads : legacyReads;
  if (typeof resource !== 'string' || !Object.hasOwn(routes, resource))
    throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_RESOURCE_NOT_ALLOWED');
  const key = resource as Resource;
  const token = credentials?.loginToken;
  const apiKey = credentials?.apiKey;
  if (!credential(token, 4096) || !credential(apiKey, 1024) ||
      (cfg.protocol === 'gateway-v1' && !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)))
    throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_CREDENTIALS_INVALID');
  const [route, params] = cfg.protocol === 'gateway-v1' ? v1Reads[key] : legacyReads.customers;
  const headers: Record<string,string> = {Accept:'application/json','Content-Type':'application/json'};
  if (cfg.protocol === 'gateway-v1') { headers[cfg.apiKeyHeader]=apiKey as string; headers.Authorization = 'Bearer ' + token; }
  const body = cfg.protocol === 'legacy' ? {...params,token} : params;
  try {
    const response = await request(new URL(route,cfg.origin),{
      method:'POST', headers, body:JSON.stringify(body), redirect:'manual', cache:'no-store',
      signal:AbortSignal.timeout(8000),
    });
    if (!response.ok || response.status === 204 || !response.body) {
      await response.body?.cancel().catch(()=>undefined);
      throw new SepidyarGatewayError(response.status === 401 || response.status === 403 ?
        'SEPIDYAR_GATEWAY_ACCESS_REJECTED' : 'SEPIDYAR_GATEWAY_HTTP_FAILED');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8',{fatal:true});
    let size = 0, json = '';
    try {
      while (true) {
        const {value,done} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1024*1024) throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_RESPONSE_TOO_LARGE');
        json += decoder.decode(value,{stream:true});
      }
      const result: unknown = JSON.parse(json + decoder.decode());
      if (Array.isArray(result)) return {resource:key,responseShape:'array',itemCount:result.length};
      if (!result || typeof result !== 'object') throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_RESPONSE_INVALID');
      const envelope = result as Record<string,unknown>;
      if (envelope.isOk === false || envelope.success === false || envelope.error)
        throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_RESPONSE_REJECTED');
      if (cfg.protocol === 'legacy') {
        if (envelope.isOk !== true || !Array.isArray(envelope.object)) throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_RESPONSE_INVALID');
        const rows=envelope.object;
        if(rows.length>5000 || rows.some(row=>!row || typeof row!=='object' || !Number.isSafeInteger((row as Record<string,unknown>).PartyId) || typeof (row as Record<string,unknown>).Name!=='string')) throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_RESPONSE_INVALID');
        const customers=rows.map(row=>{const x=row as Record<string,unknown>;return {partyId:x.PartyId as number,code:typeof x.Code==='string'?x.Code:null,name:x.Name as string,lastName:typeof x.LastName==='string'?x.LastName:'',phone:typeof x.Phone==='string'?x.Phone:null,email:typeof x.Email==='string'?x.Email:null,address:typeof x.Address==='string'?x.Address:null};});
        return {resource:key,responseShape:'object',itemCount:customers.length,customers};
      }
      return {resource:key,responseShape:'object',itemCount:Array.isArray(envelope.object)?envelope.object.length:null};
    } finally { await reader.cancel().catch(()=>undefined); }
  } catch (error) {
    if (error instanceof SepidyarGatewayError) throw error;
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
      throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_TIMEOUT');
    throw new SepidyarGatewayError('SEPIDYAR_GATEWAY_TRANSPORT_OR_FORMAT_FAILED');
  }
}
