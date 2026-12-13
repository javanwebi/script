import { constants, createPublicKey, publicEncrypt, randomUUID, type KeyObject } from 'node:crypto';

type Config = { origin: string; deviceId: string; authorization: 'raw'|'bearer'; publicKey: KeyObject };
export class SepidarV101Error extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function readSepidarV101Settings(env: NodeJS.ProcessEnv): Config|null {
  if (env.CRM_SEPIDAR_CUSTOMER_PROTOCOL !== 'v101') return null;
  try {
    const url = new URL(env.CRM_SEPIDAR_V101_ORIGIN ?? '');
    const deviceId = env.CRM_SEPIDAR_V101_INTEGRATION_ID ?? '';
    const auth = env.CRM_SEPIDAR_V101_AUTH_SCHEME;
    const pem = (env.CRM_SEPIDAR_V101_PUBLIC_KEY_PEM ?? '').replace(/\\n/g, '\n').trim();
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      !/^[1-9][0-9]{0,9}$/.test(deviceId) || Number(deviceId) > 2147483647 ||
      (auth !== 'raw' && auth !== 'bearer') ||
      pem.length > 8192 || !/^-----BEGIN (RSA )?PUBLIC KEY-----[\s\S]+-----END (RSA )?PUBLIC KEY-----$/.test(pem))
      throw Error();
    const publicKey = createPublicKey(pem);
    if (publicKey.asymmetricKeyType !== 'rsa') throw Error();
    return {origin:url.origin,deviceId,authorization:auth,publicKey};
  } catch { throw new SepidarV101Error(503, 'SEPIDAR_V101_DEVICE_SETUP_REQUIRED'); }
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
  products:'/api/Items',
  prices:'/api/PriceNoteItems',
  warehouses:'/api/Stocks',
  stock:'/api/Items/Inventories/',
  proformas:'/api/Quotations',
  invoices:'/api/invoices/',
} as const;
export type SepidarV101Resource=keyof typeof resources;
function whole(value:unknown): number {
  if(typeof value !== 'number' || !Number.isSafeInteger(value) || value<1)throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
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
    case 'products': return {itemId:whole(row.ItemID),code:label(row.Code),title:label(row.Title),unitId:whole(row.UnitID),active:active(row.IsActive)};
    case 'warehouses': return {warehouseId:whole(row.StockID),code:typeof row.Code==='number'?String(whole(row.Code)):label(row.Code),title:label(row.Title),active:active(row.IsActive)};
    case 'stock': return {itemId:whole(row.ItemRef),warehouseId:whole(row.StockeRef),tracingId:optionalNumber(row.TracingRef),quantity:numeric(row.Quantity)};
    case 'prices': return {priceId:whole(row.PriceNoteItemID),itemId:whole(row.ItemRef),unitId:whole(row.UnitRef),saleTypeId:whole(row.SaleTypeRef),
      customerGroupId:optionalNumber(row.CustomerGroupingRef),fee:numeric(row.Fee)};
    default: {
      const date=label(row.Date);
      if(!/^\d{4}-\d{2}-\d{2}(?:T[^\s]+)?$/.test(date) || !Number.isFinite(Date.parse(date)))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
      return {documentId:whole(kind==='invoices'?row.InvoiceID:row.ID),number:whole(row.Number),date,customerId:whole(row.CustomerRef),
        currencyId:whole(row.CurrencyRef), amount:numeric(row.Price),netAmount:optionalAmount(row.NetPrice)};
    }
  }
}

async function requestSignedJson(env:NodeJS.ProcessEnv, token:unknown, route:string, request:typeof fetch, collection:boolean):Promise<unknown> {
  const cfg=readSepidarV101Settings(env);
  if(!cfg)throw new SepidarV101Error(503,'SEPIDAR_V101_DEVICE_SETUP_REQUIRED');
  if(typeof token!=='string'||token.length>4096||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))
    throw new SepidarV101Error(400,'SEPIDAR_V101_PREISSUED_TOKEN_REQUIRED');
  try {
    const nonce=randomUUID();
    const encrypted=publicEncrypt({key:cfg.publicKey,padding:constants.RSA_PKCS1_PADDING},Buffer.from(nonce,'utf8')).toString('base64');
    const response=await request(new URL(route,cfg.origin),{
      method:'GET',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(collection?12000:6000),
      headers:{Accept:'application/json',GenerationVersion:'101',IntegrationID:cfg.deviceId,
        Authorization:cfg.authorization==='bearer'?'Bearer '+token:token,ArbitraryCode:nonce,EncArbitraryCode:encrypted},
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
        if(size>(collection?5*1024*1024:65536))throw new SepidarV101Error(413,'SEPIDAR_CUSTOMER_BATCH_TOO_LARGE');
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
  const body=input as {loginToken?:unknown;customerId?:unknown}|null;
  const id=typeof body?.customerId==='string'?body.customerId.trim():'';
  if(batch&&env.CRM_SEPIDAR_V101_BATCH_READ!=='1')throw new SepidarV101Error(403,'SEPIDAR_V101_BATCH_DISABLED');
  if(!batch&&(!/^[1-9][0-9]{0,9}$/.test(id)||Number(id)>2147483647))throw new SepidarV101Error(400,'SEPIDAR_V101_CUSTOMER_ID_REQUIRED');
  const data=await requestSignedJson(env,body?.loginToken,batch?'/api/Customers':'/api/Customers/'+id,request,batch);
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

export async function previewSepidarV101Resource(env:NodeJS.ProcessEnv,input:unknown,request:typeof fetch=fetch) {
  if(env.CRM_SEPIDAR_V101_RESOURCES_PREVIEW!=='1')throw new SepidarV101Error(403,'SEPIDAR_RESOURCE_PREVIEW_DISABLED');
  const body=input as {resource?:unknown;loginToken?:unknown}|null;
  const key=body?.resource;
  if(typeof key!=='string'||!Object.hasOwn(resources,key))throw new SepidarV101Error(400,'SEPIDAR_RESOURCE_UNKNOWN');
  const resource=key as SepidarV101Resource;
  const data=await requestSignedJson(env,body?.loginToken,resources[resource],request,true);
  if(!Array.isArray(data))throw new SepidarV101Error(422,'SEPIDAR_RESOURCE_MAPPING_INVALID');
  if(data.length>10000)throw new SepidarV101Error(413,'SEPIDAR_RESOURCE_TOO_LARGE');
  const items=data.slice(0,20).map(row=>projectResource(resource,row));
  return {resource,total:data.length,sample:items,truncated:data.length>items.length};
}

export async function fetchSepidarV101Customer(env: NodeJS.ProcessEnv,input: unknown,request:typeof fetch=fetch) {
  return (await requestCustomerJson(env,input,request,false))[0];
}
export async function fetchSepidarV101CustomerBatch(env: NodeJS.ProcessEnv,input: unknown,request:typeof fetch=fetch) {
  return requestCustomerJson(env,input,request,true);
}
