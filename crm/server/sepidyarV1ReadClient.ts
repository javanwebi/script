/**
 * Read-only Sepidyar Gateway v1 client.
 *
 * This adapter is intentionally separate from the native Sepidar V101 client.
 * It authenticates with username/password, receives a short-lived JWT, and uses
 * only the four verified GET-style resources exposed as POST operations by v1.
 * No Save/Delete/Generate endpoint is present in this module.
 */
export class SepidyarV1ReadError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

export type SepidyarV1Resource = 'customers' | 'products' | 'stockSummary' | 'warehouses';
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
function allowedOrigin(options:SepidyarV1Credentials):string {
  const insecure=options.origin==='http://78.39.83.109:8585'&&options.allowInsecureHttpForTesting===true;
  let secure=false;
  try {
    const parsed=new URL(options.origin);
    secure=parsed.protocol==='https:'&&parsed.username===''&&parsed.password===''&&
      parsed.pathname==='/'&&parsed.search===''&&parsed.hash===''&&
      parsed.hostname.length>0&&parsed.origin===options.origin.replace(/\/$/,'');
  } catch { secure=false; }
  if(!insecure&&!secure)throw new SepidyarV1ReadError('SEPIDYAR_V1_ORIGIN_NOT_ALLOWED');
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
     (parsed.statusCode!==undefined&&Number(parsed.statusCode)>=400))
    throw new SepidyarV1ReadError(token?'SEPIDYAR_V1_RESOURCE_REJECTED':'SEPIDYAR_V1_LOGIN_REJECTED');
  return parsed;
}
function unwrapRows(payload:unknown,arrayKey:string):unknown[] {
  if(!isObject(payload)||!isObject(payload.data)||!Array.isArray(payload.data[arrayKey]))
    throw new SepidyarV1ReadError('SEPIDYAR_V1_RESOURCE_SHAPE_INVALID');
  return payload.data[arrayKey] as unknown[];
}

/** Login once, then read each requested resource sequentially and completely. */
export async function fetchSepidyarV1Resources(
  options:SepidyarV1Credentials,
  selected:readonly SepidyarV1Resource[],
  request:typeof fetch=fetch,
):Promise<SepidyarV1ReadResult[]> {
  const base=allowedOrigin(options);
  if(!Array.isArray(selected)||selected.length<1||selected.length>Object.keys(resources).length||
     selected.some(x=>!Object.hasOwn(resources,x))||new Set(selected).size!==selected.length)
    throw new SepidyarV1ReadError('SEPIDYAR_V1_SELECTION_INVALID');

  const login=await postJson(request,new URL('/api/auth/Authentication/Login',base),
    {username:options.username,password:options.password});
  const token=pickToken(login);
  if(!token)throw new SepidyarV1ReadError('SEPIDYAR_V1_TOKEN_MISSING');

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
        if(previous&&JSON.stringify(previous)!==JSON.stringify(raw))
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


test('accepts a pinned HTTPS origin on a non-default tunnel port',async()=>{
 const request:typeof fetch=async(input)=>{
  if(String(input).endsWith('/Login'))return Response.json({success:true,data:{token}});
  return Response.json({success:true,data:{stocks:[{stockID:1,title:'Tunnel warehouse'}]}});
 };
 const [snapshot]=await fetchSepidyarV1Resources({
  origin:'https://10.8.0.2:8443',username:'operator',password:'secret'
 },['warehouses'],request);
 assert.equal(snapshot.rows[0].stockID,1);
});

test('rejects HTTPS URLs containing paths, credentials, query strings or fragments',async()=>{
 let calls=0;
 const request:typeof fetch=async()=>{calls++;return Response.json({});};
 for(const origin of [
  'https://gateway.example.test/api',
  'https://user:pass@gateway.example.test',
  'https://gateway.example.test?debug=1',
  'https://gateway.example.test#fragment'
 ]) {
  await assert.rejects(fetchSepidyarV1Resources({...credentials,origin},['warehouses'],request),
   {code:'SEPIDYAR_V1_ORIGIN_NOT_ALLOWED'});
 }
 assert.equal(calls,0);
});
