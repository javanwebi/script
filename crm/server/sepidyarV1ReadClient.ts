/**
 * Read-only Sepidyar Gateway v1 client.
 *
 * This adapter is intentionally separate from the native Sepidar V101 client.
 * It authenticates with username/password, receives a short-lived JWT, and uses
 * only the explicitly verified read-only resources exposed as POST operations by v1.
 * No Save/Delete/Generate endpoint is present in this module.
 */
export class SepidyarV1ReadError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

export type SepidyarV1Resource = 'customers' | 'products' | 'stockSummary' | 'warehouses' | 'partyPhones' | 'partyAddresses' | 'itemStocks' | 'units' | 'saleTypes' | 'locations' | 'currencies' | 'quotations' | 'invoices' | 'returnedInvoices';
export type SepidyarV1Record = Record<string, unknown>;
export type SepidyarV1Credentials = {
  origin: string;
  username: string;
  password: string;
  allowInsecureHttpForTesting?: boolean;
};
export type SepidyarV1ReadResult = {
  resource: SepidyarV1Resource;
  readAt: string;
  rows: SepidyarV1Record[];
};

const PAGE_SIZE = 100;
const MAX_ROWS = 100_000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const resources: Record<SepidyarV1Resource, {path:string; arrayKey:string; idKey:string; body:(skip:number)=>Record<string,unknown>}> = {
  customers: {path:'/api/v1/Party/Get',arrayKey:'party',idKey:'partyId',body:skip=>({take:PAGE_SIZE,skip})},
  products: {path:'/api/v1/Item/Get',arrayKey:'items',idKey:'itemID',body:skip=>({query:'ItemStockPrice',take:PAGE_SIZE,skip})},
  stockSummary: {path:'/api/v1/ItemStockSummary/Get',arrayKey:'itemstocksummary',idKey:'itemStockSummaryID',body:skip=>({take:PAGE_SIZE,skip})},
  warehouses: {path:'/api/v1/Stock/Get',arrayKey:'stocks',idKey:'stockID',body:skip=>({take:PAGE_SIZE,skip})},
  partyPhones: {path:'/api/v1/PartyPhone/Get',arrayKey:'partyPhones',idKey:'partyPhoneId',body:skip=>({take:PAGE_SIZE,skip})},
  partyAddresses: {path:'/api/v1/PartyAddress/Get',arrayKey:'partyAddresss',idKey:'partyAddressId',body:skip=>({take:PAGE_SIZE,skip})},
  itemStocks: {path:'/api/v1/ItemStock/Get',arrayKey:'itemStocks',idKey:'itemStockID',body:skip=>({take:PAGE_SIZE,skip})},
  units: {path:'/api/v1/Unit/Get',arrayKey:'units',idKey:'unitID',body:skip=>({take:PAGE_SIZE,skip})},
  saleTypes: {path:'/api/v1/SaleType/Get',arrayKey:'saletype',idKey:'saleTypeId',body:skip=>({take:PAGE_SIZE,skip})},
  locations: {path:'/api/v1/Location/Get',arrayKey:'locations',idKey:'locationId',body:skip=>({take:PAGE_SIZE,skip})},
  currencies: {path:'/api/v1/Currency/Get',arrayKey:'currencys',idKey:'currencyID',body:skip=>({take:PAGE_SIZE,skip})},
  // Live-probed 2026-12-29: responses are directly under data.<array> (verified take=20 and take=100, skip=0 and skip=100).
  // Only exact Get operations are called; no save/convert/receipt flags are sent.
  quotations: {path:'/api/v1/Quotation/Get',arrayKey:'quotations',idKey:'quotationID',body:skip=>({take:PAGE_SIZE,skip})},
  invoices: {path:'/api/v1/Invoice/Get',arrayKey:'invoices',idKey:'invoiceID',body:skip=>({take:PAGE_SIZE,skip})},
  returnedInvoices: {path:'/api/v1/ReturnedInvoice/Get',arrayKey:'returninvoices',idKey:'returnedInvoiceID',body:skip=>({take:PAGE_SIZE,skip})},
};

type JsonObject = Record<string,unknown>;
function isObject(value:unknown):value is JsonObject {
  return Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
}
function pickToken(value:unknown,depth=0):string|null {
  if(depth>5||!isObject(value))return null;
  for(const key of ['accessToken','access_token','token','jwt','bearerToken']) {
    const candidate=value[key];
    if(typeof candidate==='string'&&candidate.length>=20&&candidate.length<=8192)return candidate;
  }
  for(const key of ['data','result','payload','authentication']) {
    const token=pickToken(value[key],depth+1);
    if(token)return token;
  }
  return null;
}
async function readJson(response:Response):Promise<unknown> {
  if(!response.ok||!response.body) {
    await response.body?.cancel().catch(()=>undefined);
    throw new SepidyarV1ReadError(response.status===401||response.status===403?'SEPIDYAR_V1_AUTH_REJECTED':'SEPIDYAR_V1_HTTP_FAILED');
  }
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,body='';
  try {
    while(true) {
      const part=await reader.read();
      if(part.done)break;
      bytes+=part.value.byteLength;
      if(bytes>MAX_RESPONSE_BYTES)throw new SepidyarV1ReadError('SEPIDYAR_V1_RESPONSE_TOO_LARGE');
      body+=decoder.decode(part.value,{stream:true});
    }
    try{return JSON.parse(body+decoder.decode());}
    catch {throw new SepidyarV1ReadError('SEPIDYAR_V1_RESPONSE_INVALID');}
  } finally {await reader.cancel().catch(()=>undefined);}
}
export const SEPIDYAR_V1_APPROVED_HTTP_ORIGIN='http://78.39.83.109:8585';

export function isAllowedSepidyarV1Origin(origin:unknown):origin is string {
  if(typeof origin!=='string')return false;
  const normalized=origin.replace(/\/$/,'');
  if(normalized===SEPIDYAR_V1_APPROVED_HTTP_ORIGIN)return true;
  let secure=false;
  try {
    const parsed=new URL(origin);
    secure=parsed.protocol==='https:'&&parsed.username===''&&parsed.password===''&&
      parsed.pathname==='/'&&parsed.search===''&&parsed.hash===''&&
      parsed.hostname.length>0&&parsed.origin===normalized;
  } catch { secure=false; }
  return secure;
}
function allowedOrigin(options:SepidyarV1Credentials):string {
  if(!isAllowedSepidyarV1Origin(options.origin))throw new SepidyarV1ReadError('SEPIDYAR_V1_ORIGIN_NOT_ALLOWED');
  if(typeof options.username!=='string'||!options.username.trim()||options.username.length>200||
     typeof options.password!=='string'||!options.password||options.password.length>500)
    throw new SepidyarV1ReadError('SEPIDYAR_V1_CREDENTIALS_INVALID');
  return options.origin.replace(/\/$/,'');
}
async function postJson(request:typeof fetch,url:URL,body:Record<string,unknown>,token?:string):Promise<unknown> {
  let response:Response;
  try {
    response=await request(url,{method:'POST',headers:{
      Accept:'application/json','Content-Type':'application/json',
      ...(token?{Authorization:'Bearer '+token}:{})
    },body:JSON.stringify(body),redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
  } catch {throw new SepidyarV1ReadError('SEPIDYAR_V1_TRANSPORT_FAILED');}
  const parsed=await readJson(response);
  if(!isObject(parsed)||parsed.success===false||
     (parsed.statusCode!==undefined&&Number(parsed.statusCode)>=400)) {
    const status=Number(parsed&&typeof parsed==='object'?(parsed as Record<string,unknown>).statusCode:0);
    if(token&&(status===401||status===403))throw new SepidyarV1ReadError('SEPIDYAR_V1_AUTH_REJECTED');
    throw new SepidyarV1ReadError(token?'SEPIDYAR_V1_RESOURCE_REJECTED':'SEPIDYAR_V1_LOGIN_REJECTED');
  }
  return parsed;
}
function unwrapRows(payload:unknown,arrayKey:string):unknown[] {
  if(!isObject(payload)||!isObject(payload.data))throw new SepidyarV1ReadError('SEPIDYAR_V1_RESOURCE_SHAPE_INVALID');
  let value:unknown=payload.data;
  for(const segment of arrayKey.split('.')){
    if(!isObject(value)||!Object.hasOwn(value,segment))throw new SepidyarV1ReadError('SEPIDYAR_V1_RESOURCE_SHAPE_INVALID');
    value=value[segment];
  }
  if(!Array.isArray(value))throw new SepidyarV1ReadError('SEPIDYAR_V1_RESOURCE_SHAPE_INVALID');
  return value;
}

/** Verify credentials without retaining or exposing the short-lived JWT. */
export async function verifySepidyarV1Login(
  options:SepidyarV1Credentials,
  request:typeof fetch=fetch,
):Promise<void>{
  const base=allowedOrigin(options);
  const login=await postJson(request,new URL('/api/auth/Authentication/Login',base),
    {username:options.username,password:options.password});
  if(!pickToken(login))throw new SepidyarV1ReadError('SEPIDYAR_V1_TOKEN_MISSING');
}

/** Authenticate once so a sync cycle can reuse the short-lived read-only bearer token. */
export async function authenticateSepidyarV1ReadSession(
  options:SepidyarV1Credentials,
  request:typeof fetch=fetch,
):Promise<string>{
  const base=allowedOrigin(options);
  const login=await postJson(request,new URL('/api/auth/Authentication/Login',base),
    {username:options.username,password:options.password});
  const token=pickToken(login);
  if(!token)throw new SepidyarV1ReadError('SEPIDYAR_V1_TOKEN_MISSING');
  return token;
}

/** Login once, then read each requested resource sequentially and completely. */
export async function fetchSepidyarV1Resources(
  options:SepidyarV1Credentials,
  selected:readonly SepidyarV1Resource[],
  request:typeof fetch=fetch,
  sessionToken?:string,
):Promise<SepidyarV1ReadResult[]> {
  const base=allowedOrigin(options);
  if(!Array.isArray(selected)||selected.length<1||selected.length>Object.keys(resources).length||
     selected.some(x=>!Object.hasOwn(resources,x))||new Set(selected).size!==selected.length)
    throw new SepidyarV1ReadError('SEPIDYAR_V1_SELECTION_INVALID');

  const token=sessionToken||await authenticateSepidyarV1ReadSession(options,request);

  const output:SepidyarV1ReadResult[]=[];
  for(const resource of selected) {
    const spec=resources[resource],byId=new Map<string,SepidyarV1Record>();
    for(let skip=0;skip<MAX_ROWS;skip+=PAGE_SIZE) {
      const page=await postJson(request,new URL(spec.path,base),spec.body(skip),token);
      const rawRows=unwrapRows(page,spec.arrayKey);
      if(rawRows.length>PAGE_SIZE)throw new SepidyarV1ReadError('SEPIDYAR_V1_PAGE_INVALID');
      for(const raw of rawRows) {
        if(!isObject(raw))throw new SepidyarV1ReadError('SEPIDYAR_V1_RECORD_INVALID');
        const id=raw[spec.idKey];
        if(!Number.isSafeInteger(id)||Number(id)<0)
          throw new SepidyarV1ReadError('SEPIDYAR_V1_RECORD_ID_INVALID');
        const key=String(id),previous=byId.get(key);
        // Repeated identities across pages can mean the source shifted while paginating.
        // Never reconcile removals from such an ambiguous snapshot.
        if(previous)
          throw new SepidyarV1ReadError('SEPIDYAR_V1_DUPLICATE_ID_CONFLICT');
        byId.set(key,raw);
      }
      if(rawRows.length<PAGE_SIZE) {
        const rows=[...byId.values()];
        output.push({resource,readAt:new Date().toISOString(),
          rows:resource==='customers'?rows.filter(row=>row.isCustomer===true):rows});
        break;
      }
      if(skip+PAGE_SIZE>=MAX_ROWS)throw new SepidyarV1ReadError('SEPIDYAR_V1_ROW_LIMIT_EXCEEDED');
    }
  }
  return output;
}
