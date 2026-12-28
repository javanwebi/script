import { crmRuntimeDatabaseMode } from './postgresConfig.ts';
import { lstatSync, readFileSync } from 'node:fs';
import { constants, createHash, createPublicKey, publicEncrypt, randomUUID, type KeyObject } from 'node:crypto';

type Config = { origin: string; deviceId: string; authorization: 'raw'|'bearer'; publicKey: KeyObject; keyHeader?: 'x-api-key'|'api-key' };
export class SepidarV101Error extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function readSepidarV101Settings(env: NodeJS.ProcessEnv): Config|null {
  if (env.CRM_SEPIDAR_CUSTOMER_PROTOCOL !== 'v101') return null;
  try {
    const url = new URL(env.CRM_SEPIDAR_V101_ORIGIN ?? '');
    const deviceId = env.CRM_SEPIDAR_V101_INTEGRATION_ID ?? '';
    const auth = env.CRM_SEPIDAR_V101_AUTH_SCHEME;
    const rawKeyHeader = env.CRM_SEPIDAR_V101_GATEWAY_KEY_HEADER?.trim().toLowerCase() || undefined;
    if(rawKeyHeader!==undefined&&rawKeyHeader!=='x-api-key'&&rawKeyHeader!=='api-key')throw Error();
    const keyHeader = rawKeyHeader as Config['keyHeader'];
    const pem = (env.CRM_SEPIDAR_V101_PUBLIC_KEY_PEM ?? '').replace(/\\n/g, '\n').trim();
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      !/^[1-9][0-9]{0,9}$/.test(deviceId) || Number(deviceId) > 2147483647 ||
      (auth !== 'raw' && auth !== 'bearer') ||
      pem.length > 8192 || !/^-----BEGIN (RSA )?PUBLIC KEY-----[\s\S]+-----END (RSA )?PUBLIC KEY-----$/.test(pem))
      throw Error();
    const publicKey = createPublicKey(pem);
    if (publicKey.asymmetricKeyType !== 'rsa') throw Error();
    return {origin:url.origin,deviceId,authorization:auth,publicKey,keyHeader};
  } catch { throw new SepidarV101Error(503, 'SEPIDAR_V101_DEVICE_SETUP_REQUIRED'); }
}

// Explicit host-admin opt-in, no credentials stored and no browser-controlled target.
// /workspace is the existing read-only bind in the production CRM container.
const approvedResourceConfigPath='/workspace/.sepidar-read-config.json';
export function approvedSepidarResourceEnv(env:NodeJS.ProcessEnv, config:unknown):NodeJS.ProcessEnv|null {
  if(env.NODE_ENV!=='production'||env.CRM_RUNTIME_BACKEND!=='postgres'||env.DATA_BACKEND!=='postgres'||
    crmRuntimeDatabaseMode(env)===null||env.CRM_PREVIEW_MODE==='1'||!env.DATABASE_ENV) return null;
  if(!config||typeof config!=='object'||Array.isArray(config))return null;
  const c=config as Record<string,unknown>;
  if(Object.keys(c).some(k=>!['version','enabled','origin','integrationId','publicKeyPem','authorization','gatewayKeyHeader'].includes(k))||
    c.version!==1||c.enabled!==true||typeof c.origin!=='string'||typeof c.integrationId!=='string'||
    typeof c.publicKeyPem!=='string'||typeof c.authorization!=='string'||
    (c.gatewayKeyHeader!==undefined&&c.gatewayKeyHeader!=='x-api-key'&&c.gatewayKeyHeader!=='api-key'))return null;
  const next={...env,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',
    CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1',CRM_SEPIDAR_V101_BATCH_READ:'1',
    CRM_SEPIDAR_V101_ORIGIN:c.origin,CRM_SEPIDAR_V101_INTEGRATION_ID:c.integrationId,
    CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:c.publicKeyPem,CRM_SEPIDAR_V101_AUTH_SCHEME:c.authorization,
    CRM_SEPIDAR_V101_GATEWAY_KEY_HEADER:typeof c.gatewayKeyHeader==='string'?c.gatewayKeyHeader:''};
  try {return readSepidarV101Settings(next)?next:null;}catch{return null;}
}
export function readSepidarResourceEnv(env:NodeJS.ProcessEnv):NodeJS.ProcessEnv {
  try {
    const stat=lstatSync(approvedResourceConfigPath);
    if(!stat.isFile()||stat.uid!==0||(stat.mode&0o022)!==0||stat.size>16384)return env;
    return approvedSepidarResourceEnv(env,JSON.parse(readFileSync(approvedResourceConfigPath,'utf8')))||env;
  }catch{return env;}
}

type ReadCredentials={loginToken:string;apiKey?:string};
export function sepidarReadSessionBinding(env:NodeJS.ProcessEnv) {
  const cfg=readSepidarV101Settings(env);
  if(!cfg)throw new SepidarV101Error(503,'SEPIDAR_V101_DEVICE_SETUP_REQUIRED');
  return createHash('sha256').update(JSON.stringify([cfg.origin,cfg.deviceId,cfg.authorization,cfg.keyHeader,
    cfg.publicKey.export({format:'der',type:'spki'}).toString('base64')])).digest('hex');
}
export function createSepidarReadSessionStore(now:()=>number=Date.now) {
  const entries=new Map<string,{owner:string;binding:string;credentials:ReadCredentials;expiresAt:number;timer:ReturnType<typeof setTimeout>}>();
  const ttl=30*60_000;
  function remove(handle:string) {
    const entry=entries.get(handle);
    if(entry){clearTimeout(entry.timer);entries.delete(handle);}
  }
  return {
    issue(owner:string,binding:string,credentials:ReadCredentials) {
      for(const [handle,entry] of entries)if(entry.owner===owner||entry.expiresAt<=now())remove(handle);
      if(entries.size>=64)throw new SepidarV101Error(429,'SEPIDAR_IMPORT_BUSY');
      const handle=randomUUID(),expiresAt=now()+ttl;
      const timer=setTimeout(()=>remove(handle),ttl);timer.unref();
      entries.set(handle,{owner,binding,credentials,expiresAt,timer});
      return {handle,expiresAt};
    },
    read(handle:unknown,owner:string,binding:string) {
      const entry=typeof handle==='string'?entries.get(handle):undefined;
      if(!entry||entry.owner!==owner||entry.binding!==binding||entry.expiresAt<=now())
        throw new SepidarV101Error(401,'SEPIDAR_READ_SESSION_EXPIRED');
      return entry.credentials;
    },
    revoke(handle:unknown,owner:string) {
      if(typeof handle==='string'&&entries.get(handle)?.owner===owner)remove(handle);
    },
  };
}

type Customer = { id:string; code:string; title:string; type:'person'|'company' };
function normalizeCustomer(row: any, expectedId?: number): Customer {
  if (!row || typeof row!=='object' || Array.isArray(row) || !Number.isSafeInteger(row.CustomerID) ||
      row.CustomerID < 1 || row.CustomerID > 2147483647 ||
      (expectedId !== undefined && row.CustomerID !== expectedId) ||
      typeof row.Code!=='string' || typeof row.Title!=='string' ||
      (row.CustomerType!==1 && row.CustomerType!==2))
    throw new SepidarV101Error(422,'SEPIDAR_CUSTOMER_MAPPING_INVALID');
  return {id:String(row.CustomerID),code:row.Code,title:row.Title,type:row.CustomerType===1?'person':'company'};
}
const resources = {
  customers:'/api/Customers',
  products:'/api/Items',
  prices:'/api/PriceNoteItems',
  warehouses:'/api/Stocks',
  stock:'/api/Items/Inventories/',
  proformas:'/api/Quotations',
  invoices:'/api/invoices/',
  units:'/api/Units',
  properties:'/api/properties',
  customerGroups:'/api/CustomerGroupings',
  saleTypes:'/api/SaleTypes',
  currencies:'/api/Currencies',
  administrativeDivisions:'/api/AdministrativeDivisions',
} as const;
export type SepidarV101Resource=keyof typeof resources;
export const SEPIDAR_SELECTION_LIMIT=Object.keys(resources).length;
export function isSepidarV101Resource(value:unknown):value is SepidarV101Resource {
  return typeof value==='string' && Object.hasOwn(resources,value);
}

function whole(value:unknown): number {
  if(typeof value !== 'number' || !Number.isSafeInteger(value) || value<1)throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  return value;
}
function boundedInteger(value:unknown,min:number,max:number):number {
  if(typeof value !== 'number' || !Number.isSafeInteger(value) || value<min || value>max)
    throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  return value;
}
function numeric(value:unknown):number {
  if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER)
    throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  return value;
}
function label(value:unknown):string {
  if(typeof value!=='string'||!value.trim()||value.length>240||/[\x00-\x1f\x7f]/.test(value.trim()))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  return value.trim();
}
function optionalNumber(value:unknown) { return value==null?null:whole(value); }
function optionalAmount(value:unknown) { return value==null?null:numeric(value); }
function active(value:unknown):boolean {
  if(typeof value!=='boolean')throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  return value;
}
function projectResource(kind:SepidarV101Resource,row:any) {
  if(!row||typeof row!=='object'||Array.isArray(row))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  switch(kind) {
    case 'customers': { const customer=normalizeCustomer(row); return {customerId:customer.id,code:customer.code,title:customer.title,type:customer.type,customerGroupId:optionalNumber(row.GroupingRef),remainder:optionalAmount(row.Remainder),creditRemainder:optionalAmount(row.CreditRemainder)}; }
    case 'products': return {itemId:whole(row.ItemID),code:label(row.Code),title:label(row.Title),unitId:whole(row.UnitID),active:active(row.IsActive)};
    case 'warehouses': return {warehouseId:whole(row.StockID),code:typeof row.Code==='number'?String(whole(row.Code)):label(row.Code),title:label(row.Title),active:active(row.IsActive)};
    case 'stock': return {itemId:whole(row.ItemRef),warehouseId:whole(row.StockeRef),tracingId:optionalNumber(row.TracingRef),quantity:numeric(row.Quantity)};
    case 'prices': return {priceId:whole(row.PriceNoteItemID),itemId:whole(row.ItemRef),unitId:whole(row.UnitRef),saleTypeId:whole(row.SaleTypeRef),
      customerGroupId:optionalNumber(row.CustomerGroupingRef),tracingId:optionalNumber(row.TracingRef),fee:numeric(row.Fee)};
    case 'units': return {unitId:whole(row.UnitID), title:label(row.Title)};
    case 'properties': return {propertyId:whole(row.PropertyID), title:label(row.Title)};
    case 'customerGroups': return {customerGroupId:whole(row.CustomerGroupingID), code:boundedInteger(row.Code,0,2147483647), title:label(row.Title)};
    case 'saleTypes': return {saleTypeId:whole(row.SaleTypeID), title:label(row.Title), market:boundedInteger(row.Market,1,2)};
    case 'currencies': return {currencyId:whole(row.CurrencyID), title:label(row.Title), precision:boundedInteger(row.PrecisionCount,0,15), main:active(row.IsMain)};
    case 'administrativeDivisions': return {divisionId:whole(row.DivisionID), title:label(row.Title),
      divisionType:boundedInteger(row.Type,1,4), parentDivisionId:row.ParentDivisionRef==null||row.ParentDivisionRef===0?null:whole(row.ParentDivisionRef)};
    default: {
      const date=label(row.Date);
      if(!/^\d{4}-\d{2}-\d{2}(?:T[^\s]+)?$/.test(date) || !Number.isFinite(Date.parse(date)))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
      return {documentId:whole(kind==='invoices'?row.InvoiceID:row.ID),number:whole(row.Number),date,customerId:whole(row.CustomerRef),
        currencyId:whole(row.CurrencyRef), amount:numeric(row.Price),netAmount:optionalAmount(row.NetPrice)};
    }
  }
}

function validateReadCredentials(cfg:Config,token:unknown,apiKey:unknown):string {
  if(typeof token!=='string'||token.length>4096||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))
    throw new SepidarV101Error(400,'SEPIDAR_V101_PREISSUED_TOKEN_REQUIRED');
  if(cfg.keyHeader&&(typeof apiKey!=='string'||!/^[-!#$%&'*+./0-9=?A-Z^_`a-z{|}~:]{1,1024}$/.test(apiKey)))
    throw new SepidarV101Error(400,'SEPIDAR_GATEWAY_KEY_REQUIRED');
  if(!cfg.keyHeader&&apiKey!==undefined&&apiKey!=='')
    throw new SepidarV101Error(400,'SEPIDAR_GATEWAY_KEY_UNSUPPORTED');
  return token;
}

async function requestSignedJson(env:NodeJS.ProcessEnv, token:unknown, route:string, request:typeof fetch, collection:boolean, apiKey?:unknown):Promise<unknown> {
  const cfg=readSepidarV101Settings(env);
  if(!cfg)throw new SepidarV101Error(503,'SEPIDAR_V101_DEVICE_SETUP_REQUIRED');
  const loginToken=validateReadCredentials(cfg,token,apiKey);
  const extraHeaders:Record<string,string>={};
  if(cfg.keyHeader&&typeof apiKey==='string')extraHeaders[cfg.keyHeader]=apiKey;
  try {
    const nonce=randomUUID();
    const encrypted=publicEncrypt({key:cfg.publicKey,padding:constants.RSA_PKCS1_PADDING},Buffer.from(nonce,'utf8')).toString('base64');
    const response=await request(new URL(route,cfg.origin),{
      method:'GET',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(collection?12000:6000),
      headers:{...extraHeaders,Accept:'application/json',GenerationVersion:'101',IntegrationID:cfg.deviceId,
        Authorization:cfg.authorization==='bearer'?'Bearer '+loginToken:loginToken,ArbitraryCode:nonce,EncArbitraryCode:encrypted},
    });
    if(!response.ok||response.status===204||!/\bjson\b/i.test(response.headers.get('content-type')||'')) {
      await response.body?.cancel().catch(()=>undefined);
      throw new SepidarV101Error(response.status===401||response.status===403?401:502,
        response.status===401||response.status===403?'SEPIDAR_V101_TOKEN_OR_ACCESS_REJECTED':'SEPIDAR_RESOURCE_READ_FAILED');
    }
    const reader=response.body?.getReader();
    if(!reader)throw Error();
    let size=0,json='';
    const decoder=new TextDecoder('utf-8',{fatal:true});
    try {
      while(true) {
        const {value,done}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>(collection?32*1024*1024:65536))throw new SepidarV101Error(413,'SEPIDAR_CUSTOMER_BATCH_TOO_LARGE');
        json+=decoder.decode(value,{stream:true});
      }
      return JSON.parse(json+decoder.decode());
    } finally { await reader.cancel().catch(()=>undefined); }
  } catch(error) {
    if(error instanceof SepidarV101Error)throw error;
    throw new SepidarV101Error(502,'SEPIDAR_RESOURCE_READ_FAILED');
  }
}

async function requestCustomerJson(env: NodeJS.ProcessEnv, input:unknown, request:typeof fetch,batch:boolean) {
  const body=input as {loginToken?:unknown;customerId?:unknown;apiKey?:unknown}|null;
  const id=typeof body?.customerId==='string'?body.customerId.trim():'';
  if(batch&&env.CRM_SEPIDAR_V101_BATCH_READ!=='1')throw new SepidarV101Error(403,'SEPIDAR_V101_BATCH_DISABLED');
  if(!batch&&(!/^[1-9][0-9]{0,9}$/.test(id)||Number(id)>2147483647))throw new SepidarV101Error(400,'SEPIDAR_V101_CUSTOMER_ID_REQUIRED');
  const data=await requestSignedJson(env,body?.loginToken,batch?'/api/Customers':'/api/Customers/'+id,request,batch,body?.apiKey);
  if(!batch)return [normalizeCustomer(data,Number(id))];
  if(!Array.isArray(data))throw new SepidarV101Error(422,'SEPIDAR_CUSTOMER_MAPPING_INVALID');
  if(data.length>1000)throw new SepidarV101Error(413,'SEPIDAR_CUSTOMER_BATCH_TOO_LARGE');
  const ids=new Set<string>(),codes=new Set<string>();
  return data.map(value=>{
    const row=normalizeCustomer(value),code=row.code.trim();
    if(!code||ids.has(row.id)||codes.has(code))throw new SepidarV101Error(422,'SEPIDAR_CUSTOMER_MAPPING_INVALID');
    ids.add(row.id);codes.add(code);return row;
  });
}

// Official v1.0.0 manual p.10: fixed version path, GET, no auth headers.
export async function readSepidarV101Generation(env:NodeJS.ProcessEnv,request:typeof fetch=fetch):Promise<{ generationVersion:'101' }> {
  const cfg=readSepidarV101Settings(env);
  if(!cfg)throw new SepidarV101Error(503,'SEPIDAR_V101_DEVICE_SETUP_REQUIRED');
  try {
    const response=await request(new URL('/api/General/GenerationVersion',cfg.origin),{
      method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
    });
    if(!response.ok||!response.body){
      await response.body?.cancel().catch(()=>undefined);
      throw new SepidarV101Error(502,'SEPIDAR_VERSION_UNAVAILABLE');
    }
    const reader=response.body.getReader();
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let body='',size=0;
    try {
      while(true) {
        const {value,done}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>8192)throw new SepidarV101Error(502,'SEPIDAR_VERSION_RESPONSE_INVALID');
        body+=decoder.decode(value,{stream:true});
      }
    } finally { await reader.cancel().catch(()=>undefined); }
    let payload:unknown;
    try { payload=JSON.parse(body+decoder.decode()); }
    catch { throw new SepidarV101Error(502,'SEPIDAR_VERSION_RESPONSE_INVALID'); }
    const version=payload as {GenerationVersion?:unknown;LockNumber?:unknown}|null;
    if(typeof version?.GenerationVersion!=='string'||typeof version.LockNumber!=='string')
      throw new SepidarV101Error(502,'SEPIDAR_VERSION_RESPONSE_INVALID');
    if(version.GenerationVersion.trim()!=='101')throw new SepidarV101Error(409,'SEPIDAR_VERSION_INCOMPATIBLE');
    // Do not return or log the customer's LockNumber.
    return {generationVersion:'101'};
  } catch(error) {
    if(error instanceof SepidarV101Error)throw error;
    throw new SepidarV101Error(502,'SEPIDAR_VERSION_UNAVAILABLE');
  }
}

export async function verifySepidarV101Connection(env:NodeJS.ProcessEnv,input:unknown,request:typeof fetch=fetch) {
  const cfg=readSepidarV101Settings(env);
  if(!cfg)throw new SepidarV101Error(503,'SEPIDAR_V101_DEVICE_SETUP_REQUIRED');
  const body=input as {loginToken?:unknown;apiKey?:unknown}|null;
  validateReadCredentials(cfg,body?.loginToken,body?.apiKey);
  const result=await readSepidarV101Generation(env,request);
  await verifySepidarV101Token(env,input,request);
  return result;
}

export async function verifySepidarV101Token(env:NodeJS.ProcessEnv,input:unknown,request:typeof fetch=fetch) {
  const body=input as {loginToken?:unknown;apiKey?:unknown}|null;
  const result=await requestSignedJson(env,body?.loginToken,'/api/IsAuthorized',request,false,body?.apiKey);
  if(result!==true)throw new SepidarV101Error(401,'SEPIDAR_V101_TOKEN_OR_ACCESS_REJECTED');
}

export async function previewSepidarV101Resource(env:NodeJS.ProcessEnv,input:unknown,request:typeof fetch=fetch) {
  if(env.CRM_SEPIDAR_V101_RESOURCES_PREVIEW!=='1')throw new SepidarV101Error(403,'SEPIDAR_RESOURCE_PREVIEW_DISABLED');
  const body=input as {resource?:unknown;loginToken?:unknown;apiKey?:unknown;full?:unknown}|null;
  const key=body?.resource;
  if(!isSepidarV101Resource(key))throw new SepidarV101Error(400,'SEPIDAR_RESOURCE_UNKNOWN');
  const resource=key;
  if(resource==='customers'&&env.CRM_SEPIDAR_V101_BATCH_READ!=='1')throw new SepidarV101Error(403,'SEPIDAR_V101_BATCH_DISABLED');
  const data=await requestSignedJson(env,body?.loginToken,resources[resource],request,true,body?.apiKey);
  if(!Array.isArray(data))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  if(data.length>100000)throw new SepidarV101Error(413,'SEPIDAR_RESOURCE_TOO_LARGE');
  // Validate all returned rows, even in legacy sample mode. Full mode is bounded and explicitly requested by the authenticated selection route.
  const projected=data.map(row=>projectResource(resource,row));
  const items=body?.full===true?projected:projected.slice(0,20);
  // This measures completion of the CRM read, not the age of the source records.
  return {resource,total:data.length,sample:items,truncated:data.length>items.length,readAt:new Date().toISOString()};
}

// Sepidar manual v1.0.0 pp.36,49. This is an administrative read, not a buyer authorization check.
export async function readSepidarV101DocumentPreview(env:NodeJS.ProcessEnv,input:unknown,request:typeof fetch=fetch) {
  if(env.CRM_SEPIDAR_V101_RESOURCES_PREVIEW!=='1')throw new SepidarV101Error(403,'SEPIDAR_RESOURCE_PREVIEW_DISABLED');
  const body=input as {resource?:unknown;documentId?:unknown;customerId?:unknown;loginToken?:unknown;apiKey?:unknown}|null;
  const kind=body?.resource;
  if((kind!=='proformas'&&kind!=='invoices')||typeof body?.documentId!=='number'||
      !Number.isInteger(body.documentId)||body.documentId<1||body.documentId>2147483647||
      typeof body.customerId!=='number'||!Number.isInteger(body.customerId)||body.customerId<1||body.customerId>2147483647)
    throw new SepidarV101Error(400,'SEPIDAR_DOCUMENT_SELECTION_INVALID');
  await verifySepidarV101Connection(env,body,request);
  const route=kind==='proformas'?'/api/Quotations/':'/api/invoices/';
  const raw=await requestSignedJson(env,body.loginToken,route+body.documentId,request,false,body.apiKey);
  const header=projectResource(kind,raw);
  if(!('documentId' in header)||header.documentId!==body.documentId||header.customerId!==body.customerId)
    throw new SepidarV101Error(422,'SEPIDAR_DOCUMENT_IDENTITY_MISMATCH');
  const lineKey=kind==='proformas'?'Items':'InvoiceItems';
  const idKey=kind==='proformas'?'QuotationItemID':'InvoiceItemID';
  const lines=(raw as Record<string,unknown>)[lineKey];
  if(!Array.isArray(lines)||lines.length>500)throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  const ids=new Set<number>();
  const items=lines.map(row=>{
    if(!row||typeof row!=='object'||Array.isArray(row))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
    const lineId=whole(row[idKey]);
    if(ids.has(lineId))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
    ids.add(lineId);
    return {lineId,itemId:whole(row.ItemRef),quantity:numeric(row.Quantity),fee:numeric(row.Fee),amount:numeric(row.Price)};
  });
  return {resource:kind,header,items,readAt:new Date().toISOString()};
}

type ReferenceRow=Record<string,string|number|boolean|null|undefined>;
type ResourcePreviewResult={resource:string;ok:true;data:{sample:ReferenceRow[]}}|{resource:string;ok:false};
const previewJoins = {
  customers:[['customerGroups','customerGroupId','customerGroupTitle']],
  products:[['units','unitId','unitTitle']],
  stock:[['products','itemId','itemTitle'],['warehouses','warehouseId','warehouseTitle']],
  prices:[['products','itemId','itemTitle'],['units','unitId','unitTitle'],['saleTypes','saleTypeId','saleTypeTitle'],['customerGroups','customerGroupId','customerGroupTitle']],
  proformas:[['currencies','currencyId','currencyTitle']],
  invoices:[['currencies','currencyId','currencyTitle']],
} as const;

// Presentation only. Never fetch extra resources or substitute a guessed match.
// Duplicate reference IDs are ambiguous even when the titles happen to agree.
export function joinSepidarPreviewReferenceLabels<T extends ResourcePreviewResult>(results:readonly T[]):T[] {
  const sources=new Map<string,ReferenceRow[]>();
  for(const entry of results)if(entry.ok)sources.set(entry.resource,entry.data.sample);
  const indexes=new Map<string,Map<number,string|null>>();
  function labels(kind:string,idKey:string) {
    const cacheKey=kind+':'+idKey;
    const cached=indexes.get(cacheKey);
    if(cached)return cached;
    const index=new Map<number,string|null>();
    for(const row of sources.get(kind)??[]) {
      const id=row[idKey];
      if(typeof id==='number'&&Number.isSafeInteger(id)&&id>0&&typeof row.title==='string')
        index.set(id,index.has(id)?null:row.title);
    }
    indexes.set(cacheKey,index);
    return index;
  }
  return results.map(entry=>{
    if(!entry.ok||!Object.hasOwn(previewJoins,entry.resource))return entry;
    // Keep enrichment from expanding already large administrative exports.
    if(entry.data.sample.length>5000)return entry;
    const selected=previewJoins[entry.resource as keyof typeof previewJoins]
      .filter(([kind])=>sources.has(kind))
      .map(([kind,idKey,output])=>({idKey,output,index:labels(kind,idKey)}));
    if(!selected.length)return entry;
    return {...entry,data:{...entry.data,sample:entry.data.sample.map(row=>{
      const copy={...row};
      for(const {idKey,output,index} of selected) {
        const id=row[idKey];
        copy[output]=typeof id==='number'?index.get(id)??null:null;
      }
      return copy;
    })}};
  });
}

export async function fetchSepidarV101Customer(env: NodeJS.ProcessEnv,input: unknown,request:typeof fetch=fetch) {
  return (await requestCustomerJson(env,input,request,false))[0];
}
export async function fetchSepidarV101CustomerBatch(env: NodeJS.ProcessEnv,input: unknown,request:typeof fetch=fetch) {
  return requestCustomerJson(env,input,request,true);
}
