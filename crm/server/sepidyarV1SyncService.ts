import crypto from 'node:crypto';
import { transaction } from '../../server/db/connection.ts';
import { authenticateSepidyarV1ReadSession, fetchSepidyarV1Resources, isAllowedSepidyarV1Origin, type SepidyarV1Credentials, type SepidyarV1Resource } from './sepidyarV1ReadClient.ts';
import { normalizeSepidyarParty } from './sepidyarLoginClient.ts';
import { applySepidyarContactSync, planSepidyarContactSync } from './sepidyarContactSync.ts';

type Sql = { query(sql:string, values?:unknown[]):Promise<{rows:any[];rowCount?:number|null}> };
type Resource = SepidyarV1Resource;
const ALLOWED:readonly Resource[]=['customers','products','stockSummary','warehouses','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies','quotations','invoices','returnedInvoices'];

function stableSepidyarJson(value:unknown):string{
  if(value===null)return 'null';
  if(Array.isArray(value))return '['+value.map(stableSepidyarJson).join(',')+']';
  if(typeof value==='object'){
    const record=value as Record<string,unknown>;
    return '{'+Object.keys(record).filter(key=>record[key]!==undefined).sort()
      .map(key=>JSON.stringify(key)+':'+stableSepidyarJson(record[key])).join(',')+'}';
  }
  const encoded=JSON.stringify(value);
  return encoded===undefined?'null':encoded;
}
const DOCUMENT_ID_KEYS:Partial<Record<Resource,string>>={quotations:'quotationID',invoices:'invoiceID',returnedInvoices:'returnedInvoiceID'};
export function changedSepidyarDocumentPartyRefs(resource:Resource,previousRows:unknown,currentRows:unknown):string[]{
  const idKey=DOCUMENT_ID_KEYS[resource];if(!idKey||!Array.isArray(previousRows)||!Array.isArray(currentRows))return [];
  const previous=new Map<string,{fingerprint:string;party:string}>();
  for(const value of previousRows){if(!value||typeof value!=='object'||Array.isArray(value))continue;const row=value as Record<string,unknown>;
    if(!Number.isSafeInteger(row[idKey])||!Number.isSafeInteger(row.customerPartyRef))continue;
    previous.set(String(row[idKey]),{fingerprint:crypto.createHash('sha256').update(stableSepidyarJson(row)).digest('hex'),party:String(row.customerPartyRef)});}
  const current=new Map<string,{fingerprint:string;party:string}>();
  for(const value of currentRows){if(!value||typeof value!=='object'||Array.isArray(value))continue;const row=value as Record<string,unknown>;
    if(!Number.isSafeInteger(row[idKey])||!Number.isSafeInteger(row.customerPartyRef))continue;
    current.set(String(row[idKey]),{fingerprint:crypto.createHash('sha256').update(stableSepidyarJson(row)).digest('hex'),party:String(row.customerPartyRef)});}
  const parties=new Set<string>();
  for(const [id,entry] of current){
    const old=previous.get(id);
    if(!old||old.fingerprint!==entry.fingerprint){
      parties.add(entry.party);
      if(old&&old.party!==entry.party)parties.add(old.party);
    }
  }
  for(const [id,entry] of previous)if(!current.has(id))parties.add(entry.party);
  return [...parties].sort();
}
export async function publishSepidyarDocumentOwnerEvents(client:Sql,sourceBinding:string,resource:Resource,generation:number,partyRefs:string[],snapshotFingerprint=''){
  if(!DOCUMENT_ID_KEYS[resource]||partyRefs.length===0)return 0;
  const owners=await client.query(`SELECT (array_agg(DISTINCT c.id))[1] AS contact_id,c.portal_account_portal_user_id AS customer_key
    FROM crm.sepidar_customer_links l JOIN crm.contacts c ON c.id=l.contact_id
    WHERE l.source_binding=$1 AND l.source_customer_id=ANY($2::text[])
      AND c.portal_account_enabled=true AND c.portal_account_status='active'
      AND c.portal_account_portal_user_id IS NOT NULL AND c.portal_account_portal_user_id<>''
    GROUP BY c.portal_account_portal_user_id HAVING count(DISTINCT c.id)=1`,[sourceBinding,partyRefs]);
  let published=0;
  for(const owner of owners.rows){
    const eventId='evt-sepidyar-owner-'+crypto.createHash('sha256').update([sourceBinding,resource,generation,snapshotFingerprint,String(owner.customer_key)].join(':')).digest('hex').slice(0,40);
    const inserted=await client.query(`INSERT INTO crm."event_outbox"(id,event_type,aggregate_type,aggregate_id,payload,version,created_at,processed_at,retry_count,correlation_id,causation_id)
      VALUES($1,'customer_workspace_changed','portal_customer',$2,
        jsonb_build_object('customerKey',$3::text,'resource',$4::text,'generation',$5::bigint),1,now(),NULL,0,$6,NULL)
      ON CONFLICT(id) DO NOTHING RETURNING id`,
      [eventId,String(owner.contact_id),String(owner.customer_key),resource,generation,sourceBinding]);
    if(inserted.rowCount===1)published++;
  }
  return published;
}
// Publish a metadata-only outbox event in the same transaction as each
// successfully committed Sepidyar resource snapshot. Payloads never include
// source rows, credentials, or financial values.
function realtimeModuleForResource(resource:Resource):string {
  if(resource==='customers'||resource==='partyPhones'||resource==='partyAddresses')return 'contact';
  if(resource==='quotations')return 'proforma';
  if(resource==='invoices'||resource==='returnedInvoices')return 'order';
  if(['products','units','saleTypes','currencies'].includes(resource))return 'price_lists';
  // Warehouse, stock, item-stock and location resources use the existing
  // supply:view permission enforced by the read-only resource endpoint.
  return 'supply';
}
async function publishSepidyarResourceEvent(client:Sql,sourceBinding:string,resource:Resource,generation:number,readAt:string,rowCount:number,dedupeSuffix=''){
  const id='evt-sepidyar-'+crypto.createHash('sha256').update([sourceBinding,resource,generation,dedupeSuffix||`${rowCount}:${readAt}`].join(':')).digest('hex').slice(0,40);
  await client.query(`
    INSERT INTO crm."event_outbox"(
      id,event_type,aggregate_type,aggregate_id,payload,version,
      created_at,processed_at,retry_count,correlation_id,causation_id
    ) VALUES($1,'sepidyar_resource_synced',$2,$3,$4::jsonb,1,now(),NULL,0,$5,NULL)
    ON CONFLICT(id) DO NOTHING
  `,[id,realtimeModuleForResource(resource),sourceBinding+':'+resource,
    JSON.stringify({resource,generation,rowCount,readAt}),sourceBinding]);
}


export class SepidyarV1SyncServiceError extends Error {
  readonly code:string;
  constructor(code:string){super(code);this.code=code;}
}
function encryptionKey(env:NodeJS.ProcessEnv):Buffer {
  const raw=env.CRM_SEPIDYAR_V1_ENCRYPTION_KEY;
  if(!raw)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ENCRYPTION_KEY_REQUIRED');
  let key:Buffer;
  if(/^[a-f0-9]{64}$/i.test(raw))key=Buffer.from(raw,'hex');
  else {try{key=Buffer.from(raw,'base64');}catch{throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ENCRYPTION_KEY_INVALID');}}
  if(key.length!==32)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ENCRYPTION_KEY_INVALID');
  return key;
}
function encryptCredentials(credentials:Pick<SepidyarV1Credentials,'username'|'password'>,env:NodeJS.ProcessEnv):string {
  const key=encryptionKey(env),iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const plain=Buffer.from(JSON.stringify(credentials),'utf8');
  const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
function decryptCredentials(value:string,env:NodeJS.ProcessEnv):{username:string;password:string} {
  const [version,ivText,tagText,dataText,...extra]=value.split('.');
  if(version!=='v1'||!ivText||!tagText||!dataText||extra.length)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CREDENTIAL_CIPHERTEXT_INVALID');
  try{
    const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(env),Buffer.from(ivText,'base64url'));
    decipher.setAuthTag(Buffer.from(tagText,'base64url'));
    const plain=Buffer.concat([decipher.update(Buffer.from(dataText,'base64url')),decipher.final()]);
    const value=JSON.parse(plain.toString('utf8'));
    if(!value||typeof value.username!=='string'||typeof value.password!=='string')throw new Error();
    return {username:value.username,password:value.password};
  }catch(error){if(error instanceof SepidyarV1SyncServiceError)throw error;throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CREDENTIAL_DECRYPT_FAILED');}
}
function binding(origin:string,username:string):string {
  return crypto.createHash('sha256').update(origin+'\0'+username).digest('hex');
}
function selectedResources(value:unknown):Resource[] {
  if(!Array.isArray(value)||value.length<1||value.length>ALLOWED.length||
    value.some(x=>typeof x!=='string'||!ALLOWED.includes(x as Resource))||new Set(value).size!==value.length)
    throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SELECTION_INVALID');
  if((value.includes('stockSummary')||value.includes('itemStocks'))&&(!value.includes('products')||!value.includes('warehouses')))
    throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_DEPENDENCY_REQUIRED');
  if((value.includes('partyPhones')||value.includes('partyAddresses'))&&!value.includes('customers'))
    throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_DEPENDENCY_REQUIRED');
  if(['quotations','invoices','returnedInvoices'].some(x=>value.includes(x as Resource)) &&
    !['customers','products','warehouses','units','saleTypes','currencies'].every(x=>value.includes(x as Resource)))
    throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_DOCUMENT_DEPENDENCIES_REQUIRED');
  return value as Resource[];
}

function recordObject(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_RECORD_INVALID');
  return value as Record<string,unknown>;
}
function positiveId(value:unknown):number{
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_REFERENCE_ID_INVALID');
  return value;
}
function numericValue(value:unknown):number{
  if(typeof value!=='number'||!Number.isFinite(value))throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_NUMERIC_FIELD_INVALID');
  return value;
}
function textValue(value:unknown):string{
  if(typeof value!=='string'||!value.trim()||value.length>500)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_TEXT_FIELD_INVALID');
  return value.trim();
}
function nullableText(value:unknown):string|null{
  if(value===null||value===undefined)return null;
  if(typeof value!=='string'||value.length>2000)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_TEXT_FIELD_INVALID');
  return value;
}
function nullableId(value:unknown):number|null{
  if(value===null||value===undefined||value===0)return null;
  return positiveId(value);
}
async function persistProducts(client:Sql,binding:string,generation:number,readAt:string,rows:Record<string,unknown>[]){
  const mapped=rows.map(value=>{
    const row=recordObject(value);
    return {external_id:positiveId(row.itemID),code:textValue(row.code),title:textValue(row.title),
      unit_title:textValue(row.unit),unit_ref:positiveId(row.unitRef),sale_unit_ref:nullableId(row.saleUnitRef),
      sellable:typeof row.sellable==='boolean'?row.sellable:(()=>{throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_BOOLEAN_FIELD_INVALID')})(),
      is_active:typeof row.isActive==='boolean'?row.isActive:(()=>{throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_BOOLEAN_FIELD_INVALID')})(),
      };
  });
  await client.query(`
    INSERT INTO crm.sepidyar_v1_products
      (source_binding,external_id,code,title,unit_title,unit_ref,sale_unit_ref,sellable,is_active,generation,read_at)
    SELECT $1,x.external_id,x.code,x.title,x.unit_title,x.unit_ref,x.sale_unit_ref,x.sellable,x.is_active,$3,$4
    FROM jsonb_to_recordset($2::jsonb) AS x(
      external_id bigint,code text,title text,unit_title text,unit_ref bigint,sale_unit_ref bigint,
      sellable boolean,is_active boolean
    )
    ON CONFLICT(source_binding,external_id) DO UPDATE SET
      code=EXCLUDED.code,title=EXCLUDED.title,unit_title=EXCLUDED.unit_title,unit_ref=EXCLUDED.unit_ref,
      sale_unit_ref=EXCLUDED.sale_unit_ref,sellable=EXCLUDED.sellable,is_active=EXCLUDED.is_active,
      generation=EXCLUDED.generation,read_at=EXCLUDED.read_at
  `,[binding,JSON.stringify(mapped),generation,readAt]);
}
async function persistWarehouses(client:Sql,binding:string,generation:number,readAt:string,rows:Record<string,unknown>[]){
  const mapped=rows.map(value=>{
    const row=recordObject(value);
    return {external_id:positiveId(row.stockID),code:positiveId(row.code),title:textValue(row.title),
      phone:nullableText(row.phone),address:nullableText(row.address),account_sl_ref:nullableId(row.accountSLRef),
      is_active:typeof row.isActive==='boolean'?row.isActive:(()=>{throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_BOOLEAN_FIELD_INVALID')})(),
      };
  });
  await client.query(`
    INSERT INTO crm.sepidyar_v1_warehouses
      (source_binding,external_id,code,title,phone,address,account_sl_ref,is_active,generation,read_at)
    SELECT $1,x.external_id,x.code,x.title,x.phone,x.address,x.account_sl_ref,x.is_active,$3,$4
    FROM jsonb_to_recordset($2::jsonb) AS x(
      external_id bigint,code bigint,title text,phone text,address text,account_sl_ref bigint,
      is_active boolean
    )
    ON CONFLICT(source_binding,external_id) DO UPDATE SET
      code=EXCLUDED.code,title=EXCLUDED.title,phone=EXCLUDED.phone,address=EXCLUDED.address,
      account_sl_ref=EXCLUDED.account_sl_ref,is_active=EXCLUDED.is_active,
      generation=EXCLUDED.generation,read_at=EXCLUDED.read_at
  `,[binding,JSON.stringify(mapped),generation,readAt]);
}
async function persistStockSummary(client:Sql,binding:string,generation:number,readAt:string,rows:Record<string,unknown>[]){
  const mapped=rows.map(value=>{
    const row=recordObject(value);
    if(typeof row.feedFromClosingOperation!=='boolean')throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_BOOLEAN_FIELD_INVALID');
    return {external_id:positiveId(row.itemStockSummaryID),item_ref:positiveId(row.itemRef),
      warehouse_ref:positiveId(row.stockRef),tracing_ref:nullableId(row.tracingRef),unit_ref:positiveId(row.unitRef),
      fiscal_year_ref:positiveId(row.fiscalYearRef),input_quantity:numericValue(row.inputQuantity),
      output_quantity:numericValue(row.outputQuantity),quantity:numericValue(row.quantity),
      sale_quantity:numericValue(row.saleQuantity),sale_with_reserve_quantity:numericValue(row.saleWithReserveQuantity),
      feed_from_closing_operation:row.feedFromClosingOperation,item_code:textValue(row.itemCode),
      item_title:textValue(row.itemTitle),stock_code:textValue(row.stockCode),stock_title:textValue(row.stockTitle),
      unit_title:textValue(row.unitTitle),fiscal_year_title:textValue(row.fiscalYearTitle),};
  });
  await client.query(`
    INSERT INTO crm.sepidyar_v1_stock_balances
      (source_binding,external_id,item_ref,warehouse_ref,tracing_ref,unit_ref,fiscal_year_ref,
       input_quantity,output_quantity,quantity,sale_quantity,sale_with_reserve_quantity,
       feed_from_closing_operation,item_code,item_title,stock_code,stock_title,unit_title,fiscal_year_title,
       generation,read_at)
    SELECT $1,x.external_id,x.item_ref,x.warehouse_ref,x.tracing_ref,x.unit_ref,x.fiscal_year_ref,
      x.input_quantity,x.output_quantity,x.quantity,x.sale_quantity,x.sale_with_reserve_quantity,
      x.feed_from_closing_operation,x.item_code,x.item_title,x.stock_code,x.stock_title,x.unit_title,x.fiscal_year_title,
      $3,$4
    FROM jsonb_to_recordset($2::jsonb) AS x(
      external_id bigint,item_ref bigint,warehouse_ref bigint,tracing_ref bigint,unit_ref bigint,fiscal_year_ref bigint,
      input_quantity numeric,output_quantity numeric,quantity numeric,sale_quantity numeric,sale_with_reserve_quantity numeric,
      feed_from_closing_operation boolean,item_code text,item_title text,stock_code text,stock_title text,
      unit_title text,fiscal_year_title text
    )
    ON CONFLICT(source_binding,external_id) DO UPDATE SET
      item_ref=EXCLUDED.item_ref,warehouse_ref=EXCLUDED.warehouse_ref,tracing_ref=EXCLUDED.tracing_ref,
      unit_ref=EXCLUDED.unit_ref,fiscal_year_ref=EXCLUDED.fiscal_year_ref,input_quantity=EXCLUDED.input_quantity,
      output_quantity=EXCLUDED.output_quantity,quantity=EXCLUDED.quantity,sale_quantity=EXCLUDED.sale_quantity,
      sale_with_reserve_quantity=EXCLUDED.sale_with_reserve_quantity,
      feed_from_closing_operation=EXCLUDED.feed_from_closing_operation,item_code=EXCLUDED.item_code,
      item_title=EXCLUDED.item_title,stock_code=EXCLUDED.stock_code,stock_title=EXCLUDED.stock_title,
      unit_title=EXCLUDED.unit_title,fiscal_year_title=EXCLUDED.fiscal_year_title,
      generation=EXCLUDED.generation,read_at=EXCLUDED.read_at
  `,[binding,JSON.stringify(mapped),generation,readAt]);
}

/** Replace source-owned mirror rows after a complete successful snapshot.
 * CRM-owned contacts and historical sales documents are deliberately retained.
 */
async function reconcileSourceMirrorRows(client:Sql,binding:string,resource:Resource,rows:Record<string,unknown>[]){
  const specs:Partial<Record<Resource,{table:string;id:string}>>={
    products:{table:'crm.sepidyar_v1_products',id:'itemID'},
    warehouses:{table:'crm.sepidyar_v1_warehouses',id:'stockID'},
    stockSummary:{table:'crm.sepidyar_v1_stock_balances',id:'itemStockSummaryID'},
    partyPhones:{table:'crm.sepidyar_v1_reference_records',id:'partyPhoneId'},
    partyAddresses:{table:'crm.sepidyar_v1_reference_records',id:'partyAddressId'},
    itemStocks:{table:'crm.sepidyar_v1_reference_records',id:'itemStockID'},
    units:{table:'crm.sepidyar_v1_reference_records',id:'unitID'},
    saleTypes:{table:'crm.sepidyar_v1_reference_records',id:'saleTypeId'},
    locations:{table:'crm.sepidyar_v1_reference_records',id:'locationId'},
    currencies:{table:'crm.sepidyar_v1_reference_records',id:'currencyID'}
  };
  const spec=specs[resource];
  if(!spec)return 0;
  const ids=rows.map(value=>positiveId(recordObject(value)[spec.id]));
  if(spec.table==='crm.sepidyar_v1_reference_records'){
    return (await client.query(
      'DELETE FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1 AND resource=$2 AND NOT (external_id=ANY($3::bigint[]))',
      [binding,resource,ids]
    )).rowCount??0;
  }else if(resource==='products'){
    return (await client.query(
      `DELETE FROM ${spec.table} p
       WHERE p.source_binding=$1 AND NOT (p.external_id=ANY($2::bigint[]))
         AND NOT EXISTS (
           SELECT 1 FROM crm.sepidyar_v1_stock_balances b
           WHERE b.source_binding=p.source_binding AND b.item_ref=p.external_id
         )`,
      [binding,ids]
    )).rowCount??0;
  }else if(resource==='warehouses'){
    return (await client.query(
      `DELETE FROM ${spec.table} w
       WHERE w.source_binding=$1 AND NOT (w.external_id=ANY($2::bigint[]))
         AND NOT EXISTS (
           SELECT 1 FROM crm.sepidyar_v1_stock_balances b
           WHERE b.source_binding=w.source_binding AND b.warehouse_ref=w.external_id
         )`,
      [binding,ids]
    )).rowCount??0;
  }else{
    return (await client.query(
      `DELETE FROM ${spec.table} WHERE source_binding=$1 AND NOT (external_id=ANY($2::bigint[]))`,
      [binding,ids]
    )).rowCount??0;
  }
}

async function persistVerifiedReferenceRows(client:Sql,binding:string,resource:Resource,generation:number,readAt:string,rows:Record<string,unknown>[]){
  const ids:Record<string,string>={partyPhones:'partyPhoneId',partyAddresses:'partyAddressId',itemStocks:'itemStockID',units:'unitID',saleTypes:'saleTypeId',locations:'locationId',currencies:'currencyID'};
  const idKey=ids[resource];
  if(!idKey)return;
  const mapped=rows.map(value=>{
    const row=recordObject(value);
    const nullableNumber=(v:unknown)=>v===null||v===undefined?null:numericValue(v);
    return {
      external_id:positiveId(row[idKey]),party_ref:nullableId(row.partyRef),
      is_main:nullableNumber(row.isMain),type_code:nullableNumber(row.type),
      phone:nullableText(row.phone),address:nullableText(row.address),
      location_ref:nullableId(row.locationRef),zip_code:nullableText(row.zipCode),
      title:nullableText(row.title),city_title:nullableText(row.cityTitle),province_title:nullableText(row.provinceTitle),
      item_ref:nullableId(row.itemRef),stock_ref:nullableId(row.stockRef),
      stock_code:nullableText(row.stockCode),stock_title:nullableText(row.stockTitle),
      item_title:nullableText(row.itemTitle),item_code:nullableText(row.itemCode),
      number:nullableText(row.number),parent_ref:nullableId(row.parent)
    };
  });
  await client.query(`
    INSERT INTO crm.sepidyar_v1_reference_records
      (source_binding,resource,external_id,party_ref,is_main,type_code,phone,address,location_ref,
       zip_code,title,city_title,province_title,item_ref,stock_ref,stock_code,stock_title,
       item_title,item_code,number,parent_ref,generation,read_at)
    SELECT $1,$2,x.external_id,x.party_ref,x.is_main,x.type_code,x.phone,x.address,x.location_ref,
      x.zip_code,x.title,x.city_title,x.province_title,x.item_ref,x.stock_ref,x.stock_code,x.stock_title,
      x.item_title,x.item_code,x.number,x.parent_ref,$4,$5
    FROM jsonb_to_recordset($3::jsonb) AS x(
      external_id bigint,party_ref bigint,is_main smallint,type_code smallint,phone text,address text,
      location_ref bigint,zip_code text,title text,city_title text,province_title text,
      item_ref bigint,stock_ref bigint,stock_code text,stock_title text,item_title text,item_code text,
      number text,parent_ref bigint
    )
    ON CONFLICT(source_binding,resource,external_id) DO UPDATE SET
      party_ref=EXCLUDED.party_ref,is_main=EXCLUDED.is_main,type_code=EXCLUDED.type_code,
      phone=EXCLUDED.phone,address=EXCLUDED.address,location_ref=EXCLUDED.location_ref,
      zip_code=EXCLUDED.zip_code,title=EXCLUDED.title,city_title=EXCLUDED.city_title,
      province_title=EXCLUDED.province_title,item_ref=EXCLUDED.item_ref,stock_ref=EXCLUDED.stock_ref,
      stock_code=EXCLUDED.stock_code,stock_title=EXCLUDED.stock_title,item_title=EXCLUDED.item_title,
      item_code=EXCLUDED.item_code,number=EXCLUDED.number,parent_ref=EXCLUDED.parent_ref,
      generation=EXCLUDED.generation,read_at=EXCLUDED.read_at
  `,[binding,resource,JSON.stringify(mapped),generation,readAt]);
}

/** Resolve a CRM contact only against the active source identity; never match by phone or name. */
export async function resolveSepidyarV1ContactPartyRef(client:Sql,sourceBinding:string,contactId:string):Promise<string|null>{
  // Prefer an explicitly approved canonical CRM-to-Sepidar link. Fall back to
  // the source-owned imported contact only when no canonical link exists.
  const linked=await client.query(`
    SELECT l.source_customer_id
    FROM crm.sepidar_customer_links l
    JOIN crm.contacts c ON c.id=l.contact_id
    WHERE l.source_binding=$1 AND l.contact_id=$2
    LIMIT 2
  `,[sourceBinding,contactId]);
  if(linked.rows.length>1)return null;
  if(linked.rows.length===1){
    const value=String(linked.rows[0].source_customer_id||'');
    return /^\d{1,10}$/.test(value)?value:null;
  }
  const contact=await client.query("SELECT external_id FROM crm.contacts WHERE id=$1 AND source_system='sepidyar_v1'",[contactId]);
  const externalId=contact.rows[0]?.external_id;
  const prefix='sepidyar:'+sourceBinding+':';
  const suffix=typeof externalId==='string'&&externalId.startsWith(prefix)?externalId.slice(prefix.length):'';
  return /^\d{1,10}$/.test(suffix)?suffix:null;
}

/** Reference data is isolated by source binding and, for customer detail, by the resolved party ID. */
export async function readSepidyarV1ReferencePage(client:Sql,input:{
  sourceBinding:string;generation:number;resource:string;pageSize:number;offset:number;partyRef:string|null;
}){
  const {sourceBinding,generation,resource,pageSize,offset,partyRef}=input;
  const result=await client.query(`
    SELECT external_id,party_ref,is_main,type_code,phone,address,location_ref,zip_code,title,city_title,province_title,
      item_ref,stock_ref,stock_code,stock_title,item_title,item_code,number,read_at
    FROM crm.sepidyar_v1_reference_records
    WHERE source_binding=$1 AND generation=$2 AND resource=$3 AND ($6::bigint IS NULL OR party_ref=$6::bigint)
    ORDER BY is_main DESC NULLS LAST,external_id LIMIT $4 OFFSET $5
  `,[sourceBinding,generation,resource,pageSize,offset,partyRef]);
  const count=await client.query(
    'SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1 AND generation=$2 AND resource=$3 AND ($4::bigint IS NULL OR party_ref=$4::bigint)',
    [sourceBinding,generation,resource,partyRef]);
  return {records:result.rows,total:Number(count.rows[0]?.total??0),readAt:count.rows[0]?.read_at??null};
}

export async function persistSepidyarSalesDocuments(client:Sql,sourceBinding:string,resource:Resource,generation:number,readAt:string,rows:Record<string,unknown>[]){
  const specs={quotations:{id:'quotationID',items:'quotationItem',lineId:'quotationItemID'},invoices:{id:'invoiceID',items:'invoiceItem',lineId:'invoiceItemID'},returnedInvoices:{id:'returnedInvoiceID',items:'returnedInvoiceItem',lineId:'returnedInvoiceItemID'}} as const;
  const spec=specs[resource as keyof typeof specs];if(!spec)return;
  const nullableNumber=(v:unknown)=>v===null||v===undefined?null:numericValue(v);
  const nullableBoolean=(v:unknown)=>v===null||v===undefined?null:typeof v==='boolean'?v:(()=>{throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_BOOLEAN_FIELD_INVALID')})();
  for(const value of rows){
    const row=recordObject(value),externalId=positiveId(row[spec.id]),customerPartyRef=positiveId(row.customerPartyRef);
    const document={
      external_id:externalId,customer_party_ref:customerPartyRef,quotation_ref:nullableId(row.quotationRef),
      customer_name:nullableText(row.customerRealName),customer_name_en:nullableText(row.customerRealName_En),
      party_code:nullableText(row.partyCode),document_number:row.number===null||row.number===undefined?null:String(row.number),
      note:nullableText(row.note),sale_type_ref:nullableId(row.saleTypeRef),party_address_ref:nullableId(row.partyAddressRef),
      document_date:nullableText(row.date),expiration_date:nullableText(row.expirationDate),currency_ref:nullableId(row.currencyRef),
      delivery_location_ref:nullableId(row.deliveryLocationRef),price:nullableNumber(row.price),net_price:nullableNumber(row.netPrice),
      price_in_base_currency:nullableNumber(row.priceInBaseCurrency),discount:nullableNumber(row.discount),
      discount_in_base_currency:nullableNumber(row.discountInBaseCurrency),addition:nullableNumber(row.addition),
      addition_in_base_currency:nullableNumber(row.additionInBaseCurrency),tax:nullableNumber(row.tax),
      tax_in_base_currency:nullableNumber(row.taxInBaseCurrency),duty:nullableNumber(row.duty),
      duty_in_base_currency:nullableNumber(row.dutyInBaseCurrency),net_price_in_base_currency:nullableNumber(row.netPriceInBaseCurrency),
      rate:nullableNumber(row.rate),version:nullableNumber(row.version),creator:nullableId(row.creator),
      creation_date:nullableText(row.creationDate),last_modifier:nullableId(row.lastModifier),
      last_modification_date:nullableText(row.lastModificationDate),closed:nullableBoolean(row.closed),
      fiscal_year_ref:nullableId(row.fiscalYearRef),receipt_ref:nullableId(row.receiptRef),payment_ref:nullableId(row.paymentRef)
    };
    await client.query(`
      INSERT INTO crm.sepidyar_v1_sales_documents
        (source_binding,resource,external_id,customer_party_ref,quotation_ref,customer_name,customer_name_en,party_code,document_number,
         note,sale_type_ref,party_address_ref,document_date,expiration_date,currency_ref,delivery_location_ref,
         price,net_price,price_in_base_currency,discount,discount_in_base_currency,addition,addition_in_base_currency,
         tax,tax_in_base_currency,duty,duty_in_base_currency,net_price_in_base_currency,rate,version,creator,
         creation_date,last_modifier,last_modification_date,closed,fiscal_year_ref,receipt_ref,payment_ref,generation,read_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40)
      ON CONFLICT(source_binding,resource,external_id) DO UPDATE SET
        customer_party_ref=EXCLUDED.customer_party_ref,quotation_ref=EXCLUDED.quotation_ref,
        customer_name=EXCLUDED.customer_name,customer_name_en=EXCLUDED.customer_name_en,
        party_code=EXCLUDED.party_code,document_number=EXCLUDED.document_number,note=EXCLUDED.note,
        sale_type_ref=EXCLUDED.sale_type_ref,party_address_ref=EXCLUDED.party_address_ref,
        document_date=EXCLUDED.document_date,expiration_date=EXCLUDED.expiration_date,currency_ref=EXCLUDED.currency_ref,
        delivery_location_ref=EXCLUDED.delivery_location_ref,price=EXCLUDED.price,net_price=EXCLUDED.net_price,
        price_in_base_currency=EXCLUDED.price_in_base_currency,discount=EXCLUDED.discount,
        discount_in_base_currency=EXCLUDED.discount_in_base_currency,addition=EXCLUDED.addition,
        addition_in_base_currency=EXCLUDED.addition_in_base_currency,tax=EXCLUDED.tax,
        tax_in_base_currency=EXCLUDED.tax_in_base_currency,duty=EXCLUDED.duty,duty_in_base_currency=EXCLUDED.duty_in_base_currency,
        net_price_in_base_currency=EXCLUDED.net_price_in_base_currency,rate=EXCLUDED.rate,version=EXCLUDED.version,
        creator=EXCLUDED.creator,creation_date=EXCLUDED.creation_date,last_modifier=EXCLUDED.last_modifier,
        last_modification_date=EXCLUDED.last_modification_date,closed=EXCLUDED.closed,
        fiscal_year_ref=EXCLUDED.fiscal_year_ref,receipt_ref=EXCLUDED.receipt_ref,payment_ref=EXCLUDED.payment_ref,
        generation=EXCLUDED.generation,read_at=EXCLUDED.read_at
    `,[sourceBinding,resource,document.external_id,document.customer_party_ref,document.quotation_ref,document.customer_name,
      document.customer_name_en,document.party_code,document.document_number,document.note,document.sale_type_ref,document.party_address_ref,
      document.document_date,document.expiration_date,document.currency_ref,document.delivery_location_ref,document.price,
      document.net_price,document.price_in_base_currency,document.discount,document.discount_in_base_currency,document.addition,
      document.addition_in_base_currency,document.tax,document.tax_in_base_currency,document.duty,document.duty_in_base_currency,
      document.net_price_in_base_currency,document.rate,document.version,document.creator,document.creation_date,document.last_modifier,
      document.last_modification_date,document.closed,document.fiscal_year_ref,document.receipt_ref,document.payment_ref,generation,readAt]);
    const rawItems=row[spec.items];
    if(!Array.isArray(rawItems))throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_DOCUMENT_ITEMS_INVALID');
    if(resource==='quotations'){
      const canonicalLink=await client.query(`
        SELECT l.contact_id AS id
        FROM crm.sepidar_customer_links l
        JOIN crm.contacts c ON c.id=l.contact_id
        WHERE l.source_binding=$1 AND l.source_customer_id=$2
        LIMIT 2
      `,[sourceBinding,String(customerPartyRef)]);
      const importedContact=canonicalLink.rows.length===0?await client.query(
        "SELECT id FROM crm.contacts WHERE source_system='sepidyar_v1' AND external_id=$1 LIMIT 2",
        ['sepidyar:'+sourceBinding+':'+customerPartyRef]
      ):null;
      const contactRows=canonicalLink.rows.length?canonicalLink.rows:(importedContact?.rows||[]);
      const contactId=contactRows.length===1?String(contactRows[0].id):null;
      const fingerprint=crypto.createHash('sha256')
        .update(JSON.stringify({document,items:rawItems}))
        .digest('hex');
      const inserted=await client.query(`
        INSERT INTO crm.sepidyar_v1_proforma_delivery
          (source_binding,external_document_id,contact_id,source_fingerprint,status)
        VALUES($1,$2,$3,$4,
          CASE WHEN $5::boolean THEN 'closed_in_sepidar'
               WHEN $3::text IS NULL THEN 'unmatched' ELSE 'needs_review' END)
        ON CONFLICT(source_binding,external_document_id) DO NOTHING
        RETURNING contact_id,status
      `,[sourceBinding,externalId,contactId,fingerprint,document.closed===true]);
      if(inserted.rowCount){
        await client.query(`
          INSERT INTO crm.sepidyar_v1_proforma_delivery_events
            (source_binding,external_document_id,contact_id,event_type,actor_name)
          VALUES($1,$2,$3,$4,'همگام‌سازی سپیدار')
        `,[sourceBinding,externalId,contactId,document.closed===true?'source_closed':'detected']);
      }else{
        const changed=await client.query(`
          UPDATE crm.sepidyar_v1_proforma_delivery q
          SET contact_id=$3,
              source_fingerprint=$4,
              status=CASE
                WHEN q.source_fingerprint IS NULL AND q.status IN ('historical','historical_unmatched') THEN q.status
                WHEN $5::boolean THEN 'closed_in_sepidar'
                WHEN $3::text IS NULL THEN 'unmatched'
                ELSE 'needs_review'
              END,
              reviewed_by_user_id=NULL,reviewed_at=NULL,
              sent_by_user_id=NULL,sent_at=NULL,viewed_at=NULL,
              customer_action=NULL,customer_action_at=NULL,customer_note=NULL,
              updated_at=now()
          WHERE q.source_binding=$1 AND q.external_document_id=$2
            AND (q.source_fingerprint IS DISTINCT FROM $4 OR q.contact_id IS DISTINCT FROM $3)
          RETURNING status
        `,[sourceBinding,externalId,contactId,fingerprint,document.closed===true]);
        if(changed.rowCount && !['historical','historical_unmatched'].includes(String(changed.rows[0].status))){
          await client.query(`
            INSERT INTO crm.sepidyar_v1_proforma_delivery_events
              (source_binding,external_document_id,contact_id,event_type,actor_name)
            VALUES($1,$2,$3,$4,'همگام‌سازی سپیدار')
          `,[sourceBinding,externalId,contactId,document.closed===true?'source_closed':'source_updated']);
        }
      }
      const promoted=await client.query(`
        UPDATE crm.sepidyar_v1_proforma_delivery q
        SET contact_id=$3,status='needs_review',updated_at=now()
        WHERE q.source_binding=$1 AND q.external_document_id=$2
          AND q.status='unmatched' AND q.contact_id IS NULL AND $3::text IS NOT NULL
        RETURNING q.contact_id
      `,[sourceBinding,externalId,contactId]);
      if(promoted.rowCount){
        await client.query(`
          INSERT INTO crm.sepidyar_v1_proforma_delivery_events
            (source_binding,external_document_id,contact_id,event_type,actor_name)
          VALUES($1,$2,$3,'detected','تطبیق مشتری سپیدیار')
        `,[sourceBinding,externalId,contactId]);
      }
    }
    const items=rawItems.map(itemValue=>{
      const item=recordObject(itemValue);
      return {
        external_id:positiveId(item[spec.lineId]),row_id:nullableNumber(item.rowID),item_ref:positiveId(item.itemRef),
        tracing_ref:nullableId(item.tracingRef),stock_ref:nullableId(item.stockRef),quantity:nullableNumber(item.quantity),
        secondary_quantity:nullableNumber(item.secondaryQuantity),fee:nullableNumber(item.fee),price:nullableNumber(item.price),
        price_in_base_currency:nullableNumber(item.priceInBaseCurrency),discount:nullableNumber(item.discount),
        discount_in_base_currency:nullableNumber(item.discountInBaseCurrency),price_info_discount_rate:nullableNumber(item.priceInfoDiscountRate),
        price_info_price_discount:nullableNumber(item.priceInfoPriceDiscount),price_info_percent_discount:nullableNumber(item.priceInfoPercentDiscount),
        aggregate_amount_discount_rate:nullableNumber(item.aggregateAmountDiscountRate),aggregate_amount_price_discount:nullableNumber(item.aggregateAmountPriceDiscount),
        aggregate_amount_percent_discount:nullableNumber(item.aggregateAmountPercentDiscount),customer_discount:nullableNumber(item.customerDiscount),
        customer_discount_rate:nullableNumber(item.customerDiscountRate),addition:nullableNumber(item.addition),
        addition_in_base_currency:nullableNumber(item.additionInBaseCurrency),
        addition_factor_vat_effective:nullableNumber(item.additionFactor_VatEffective),
        addition_factor_in_base_currency_vat_effective:nullableNumber(item.additionFactorInBaseCurrency_VatEffective),
        addition_factor_vat_ineffective:nullableNumber(item.additionFactor_VatIneffective),
        addition_factor_in_base_currency_vat_ineffective:nullableNumber(item.additionFactorInBaseCurrency_VatIneffective),
        tax:nullableNumber(item.tax),tax_in_base_currency:nullableNumber(item.taxInBaseCurrency),duty:nullableNumber(item.duty),
        duty_in_base_currency:nullableNumber(item.dutyInBaseCurrency),net_price:nullableNumber(item.netPrice),
        net_price_in_base_currency:nullableNumber(item.netPriceInBaseCurrency),rate:nullableNumber(item.rate),
        used_quantity:nullableNumber(item.usedQuantity),tax_rate:nullableNumber(item.taxRate),
        quotation_item_ref:nullableId(item.quotationItemRef),discount_quotation_item_ref:nullableId(item.discountQuotationItemRef),
        product_pack_ref:nullableId(item.productPackRef),product_pack_quantity:nullableNumber(item.productPackQuantity),
        is_aggregate_discount_invoice_item:nullableBoolean(item.isAggregateDiscountInvoiceItem),
        is_ready_for_product_order:nullableBoolean(item.isReadyForProductOrder),
        stock_code:nullableText(item.stockCode),stock_title:nullableText(item.stockTitle),default_stock_ref:nullableId(item.defaultStockRef),
        default_stock_code:nullableText(item.defaultStockCode),default_stock_title:nullableText(item.defaultStockTitle),
        unit_title:nullableText(item.unitTitle),item_code:nullableText(item.itemCode),item_title:nullableText(item.itemTitle),
        item_type:nullableNumber(item.itemType),description:nullableText(item.description),description_en:nullableText(item.description_En)
      };
    });
    // A stock summary may appear on several document lines. Keep each occurrence
    // scoped to its exact source document/line and retain the source array order.
    // The returned-invoice stock child schema has not been live-verified.
    const stocks=resource==='quotations'||resource==='invoices'?rawItems.flatMap((itemValue,index)=>{
      const raw=recordObject(itemValue).stocks;
      if(raw===null||raw===undefined)return [];
      if(!Array.isArray(raw))throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_DOCUMENT_STOCKS_INVALID');
      return raw.map((stockValue,position)=>{
        const stock=recordObject(stockValue);
        return {
          line_external_id:items[index].external_id,position,
          item_stock_summary_id:nullableId(stock.itemStockSummaryID),stock_ref:nullableId(stock.stockRef),
          item_ref:nullableId(stock.itemRef),tracing_ref:nullableId(stock.tracingRef),
          source_order:nullableNumber(stock.order),unit_ref:nullableId(stock.unitRef),
          input_quantity:nullableNumber(stock.inputQuantity),output_quantity:nullableNumber(stock.outputQuantity),
          quantity:nullableNumber(stock.quantity),sale_quantity:nullableNumber(stock.saleQuantity),
          sale_with_reserve_quantity:nullableNumber(stock.saleWithReserveQuantity),
          fiscal_year_ref:nullableId(stock.fiscalYearRef),feed_from_closing_operation:nullableBoolean(stock.feedFromClosingOperation),
          item_title:nullableText(stock.itemTitle),item_code:nullableText(stock.itemCode),stock_code:nullableText(stock.stockCode),
          stock_title:nullableText(stock.stockTitle),unit_title:nullableText(stock.unitTitle),fiscal_year_title:nullableText(stock.fiscalYearTitle)
        };
      });
    }):[];
    await client.query('DELETE FROM crm.sepidyar_v1_sales_document_items WHERE source_binding=$1 AND resource=$2 AND document_external_id=$3',[sourceBinding,resource,externalId]);
    if(items.length)await client.query(`
      INSERT INTO crm.sepidyar_v1_sales_document_items
        (source_binding,resource,document_external_id,external_id,row_id,item_ref,tracing_ref,stock_ref,quantity,secondary_quantity,
         fee,price,price_in_base_currency,discount,discount_in_base_currency,price_info_discount_rate,price_info_price_discount,
         price_info_percent_discount,aggregate_amount_discount_rate,aggregate_amount_price_discount,aggregate_amount_percent_discount,
         customer_discount,customer_discount_rate,addition,addition_in_base_currency,addition_factor_vat_effective,
         addition_factor_in_base_currency_vat_effective,addition_factor_vat_ineffective,addition_factor_in_base_currency_vat_ineffective,
         tax,tax_in_base_currency,duty,duty_in_base_currency,net_price,net_price_in_base_currency,rate,used_quantity,tax_rate,
         quotation_item_ref,discount_quotation_item_ref,product_pack_ref,product_pack_quantity,is_aggregate_discount_invoice_item,
         is_ready_for_product_order,stock_code,stock_title,default_stock_ref,default_stock_code,default_stock_title,
         unit_title,item_code,item_title,item_type,description,description_en,generation,read_at)
      SELECT $1,$2,$3,x.external_id,x.row_id,x.item_ref,x.tracing_ref,x.stock_ref,x.quantity,x.secondary_quantity,
        x.fee,x.price,x.price_in_base_currency,x.discount,x.discount_in_base_currency,x.price_info_discount_rate,x.price_info_price_discount,
        x.price_info_percent_discount,x.aggregate_amount_discount_rate,x.aggregate_amount_price_discount,x.aggregate_amount_percent_discount,
        x.customer_discount,x.customer_discount_rate,x.addition,x.addition_in_base_currency,x.addition_factor_vat_effective,
        x.addition_factor_in_base_currency_vat_effective,x.addition_factor_vat_ineffective,x.addition_factor_in_base_currency_vat_ineffective,
        x.tax,x.tax_in_base_currency,x.duty,x.duty_in_base_currency,x.net_price,x.net_price_in_base_currency,x.rate,x.used_quantity,x.tax_rate,
        x.quotation_item_ref,x.discount_quotation_item_ref,x.product_pack_ref,x.product_pack_quantity,x.is_aggregate_discount_invoice_item,
        x.is_ready_for_product_order,x.stock_code,x.stock_title,x.default_stock_ref,x.default_stock_code,x.default_stock_title,
        x.unit_title,x.item_code,x.item_title,x.item_type,x.description,x.description_en,$4,$5
      FROM jsonb_to_recordset($6::jsonb) AS x(
        external_id bigint,row_id numeric,item_ref bigint,tracing_ref bigint,stock_ref bigint,quantity numeric,secondary_quantity numeric,
        fee numeric,price numeric,price_in_base_currency numeric,discount numeric,discount_in_base_currency numeric,
        price_info_discount_rate numeric,price_info_price_discount numeric,price_info_percent_discount numeric,
        aggregate_amount_discount_rate numeric,aggregate_amount_price_discount numeric,aggregate_amount_percent_discount numeric,
        customer_discount numeric,customer_discount_rate numeric,addition numeric,addition_in_base_currency numeric,
        addition_factor_vat_effective numeric,addition_factor_in_base_currency_vat_effective numeric,
        addition_factor_vat_ineffective numeric,addition_factor_in_base_currency_vat_ineffective numeric,
        tax numeric,tax_in_base_currency numeric,duty numeric,duty_in_base_currency numeric,net_price numeric,
        net_price_in_base_currency numeric,rate numeric,used_quantity numeric,tax_rate numeric,quotation_item_ref bigint,
        discount_quotation_item_ref bigint,product_pack_ref bigint,product_pack_quantity numeric,
        is_aggregate_discount_invoice_item boolean,is_ready_for_product_order boolean,stock_code text,stock_title text,
        default_stock_ref bigint,default_stock_code text,default_stock_title text,unit_title text,item_code text,item_title text,
        item_type numeric,description text,description_en text
      )
    `,[sourceBinding,resource,externalId,generation,readAt,JSON.stringify(items)]);
    if(stocks.length)await client.query(`
      INSERT INTO crm.sepidyar_v1_sales_document_item_stocks
        (source_binding,resource,document_external_id,line_external_id,position,item_stock_summary_id,stock_ref,item_ref,tracing_ref,
         source_order,unit_ref,input_quantity,output_quantity,quantity,sale_quantity,sale_with_reserve_quantity,fiscal_year_ref,
         feed_from_closing_operation,item_title,item_code,stock_code,stock_title,unit_title,fiscal_year_title,generation,read_at)
      SELECT $1,$2,$3,x.line_external_id,x.position,x.item_stock_summary_id,x.stock_ref,x.item_ref,x.tracing_ref,
        x.source_order,x.unit_ref,x.input_quantity,x.output_quantity,x.quantity,x.sale_quantity,x.sale_with_reserve_quantity,x.fiscal_year_ref,
        x.feed_from_closing_operation,x.item_title,x.item_code,x.stock_code,x.stock_title,x.unit_title,x.fiscal_year_title,$4,$5
      FROM jsonb_to_recordset($6::jsonb) AS x(
        line_external_id bigint,position integer,item_stock_summary_id bigint,stock_ref bigint,item_ref bigint,tracing_ref bigint,
        source_order numeric,unit_ref bigint,input_quantity numeric,output_quantity numeric,quantity numeric,sale_quantity numeric,
        sale_with_reserve_quantity numeric,fiscal_year_ref bigint,feed_from_closing_operation boolean,item_title text,item_code text,
        stock_code text,stock_title text,unit_title text,fiscal_year_title text
      )
    `,[sourceBinding,resource,externalId,generation,readAt,JSON.stringify(stocks)]);
  }
}

export async function readSepidyarV1SalesDocumentsPage(client:Sql,input:{
  sourceBinding:string;partyRef:string;pageSize:number;offset:number;resource?:string;documentId?:string;
}){
  const {sourceBinding,partyRef,pageSize,offset,resource,documentId}=input;
  const sourceCustomer=await client.query(`
    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM jsonb_array_elements(s.rows) AS p(value)
      WHERE p.value->>'partyId'=$2
    ) THEN 'active' ELSE 'missing_in_source' END AS status
    FROM crm.sepidyar_v1_sync_snapshots s WHERE s.source_binding=$1 AND s.resource='customers'
  `,[sourceBinding,partyRef]);
  const customerSourceStatus=sourceCustomer.rows[0]?.status??'unknown';
  const docs=await client.query(`
    SELECT resource,external_id,customer_party_ref,quotation_ref,customer_name,customer_name_en,party_code,document_number,note,
      sale_type_ref,party_address_ref,document_date,expiration_date,currency_ref,delivery_location_ref,
      price,net_price,price_in_base_currency,discount,discount_in_base_currency,addition,addition_in_base_currency,
      tax,tax_in_base_currency,duty,duty_in_base_currency,net_price_in_base_currency,rate,version,creator,
      creation_date,last_modifier,last_modification_date,closed,fiscal_year_ref,receipt_ref,payment_ref,read_at,
      EXISTS (SELECT 1 FROM crm.sepidyar_v1_sync_snapshots s
        WHERE s.source_binding=d.source_binding AND s.resource=d.resource AND s.read_at>d.read_at) AS source_missing
    FROM crm.sepidyar_v1_sales_documents d WHERE source_binding=$1 AND customer_party_ref=$2 AND d.removed_from_source_at IS NULL
      AND ($5::text IS NULL OR resource=$5) AND ($6::bigint IS NULL OR external_id=$6)
    ORDER BY document_date DESC NULLS LAST,resource,external_id DESC LIMIT $3 OFFSET $4
  `,[sourceBinding,partyRef,pageSize,offset,resource||null,documentId||null]);
  const count=await client.query('SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1 AND customer_party_ref=$2 AND removed_from_source_at IS NULL AND ($3::text IS NULL OR resource=$3) AND ($4::bigint IS NULL OR external_id=$4)',[sourceBinding,partyRef,resource||null,documentId||null]);
  const groupedCounts=await client.query(`
    SELECT resource,count(*)::int AS total
    FROM crm.sepidyar_v1_sales_documents
    WHERE source_binding=$1 AND customer_party_ref=$2 AND removed_from_source_at IS NULL
    GROUP BY resource
  `,[sourceBinding,partyRef]);
  const totalsByResource={quotations:0,invoices:0,returnedInvoices:0};
  for(const entry of groupedCounts.rows){
    if(entry.resource in totalsByResource)totalsByResource[entry.resource as keyof typeof totalsByResource]=Number(entry.total||0);
  }
  const ids=docs.rows.map((row:any)=>String(row.external_id));
  let items:any[]=[];
  if(ids.length){
    const result=await client.query(`
      SELECT resource,document_external_id,external_id,row_id,item_ref,tracing_ref,stock_ref,quantity,secondary_quantity,fee,price,
        price_in_base_currency,discount,discount_in_base_currency,price_info_discount_rate,price_info_price_discount,price_info_percent_discount,
        aggregate_amount_discount_rate,aggregate_amount_price_discount,aggregate_amount_percent_discount,customer_discount,customer_discount_rate,
        addition,addition_in_base_currency,addition_factor_vat_effective,addition_factor_in_base_currency_vat_effective,
        addition_factor_vat_ineffective,addition_factor_in_base_currency_vat_ineffective,tax,tax_in_base_currency,duty,duty_in_base_currency,
        net_price,net_price_in_base_currency,rate,used_quantity,tax_rate,quotation_item_ref,discount_quotation_item_ref,product_pack_ref,
        product_pack_quantity,is_aggregate_discount_invoice_item,is_ready_for_product_order,stock_code,stock_title,default_stock_ref,
        default_stock_code,default_stock_title,unit_title,item_code,item_title,item_type,description,description_en,read_at
      FROM crm.sepidyar_v1_sales_document_items
      WHERE source_binding=$1 AND document_external_id=ANY($2::bigint[])
      ORDER BY resource,document_external_id,row_id NULLS LAST,external_id
    `,[sourceBinding,ids]);
    items=result.rows;
  }
  const stockGroups=new Map<string,any[]>();
  if(ids.length){
    const stocks=await client.query(`
      SELECT s.resource,s.document_external_id,s.line_external_id,s.position,s.item_stock_summary_id,s.stock_ref,s.item_ref,s.tracing_ref,
        s.source_order,s.unit_ref,s.input_quantity,s.output_quantity,s.quantity,s.sale_quantity,s.sale_with_reserve_quantity,
        s.fiscal_year_ref,s.feed_from_closing_operation,s.item_title,s.item_code,s.stock_code,s.stock_title,s.unit_title,s.fiscal_year_title,s.read_at
      FROM crm.sepidyar_v1_sales_document_item_stocks s
      JOIN crm.sepidyar_v1_sales_documents d ON d.source_binding=s.source_binding AND d.resource=s.resource
        AND d.external_id=s.document_external_id
      WHERE s.source_binding=$1 AND d.customer_party_ref=$2 AND d.removed_from_source_at IS NULL AND s.document_external_id=ANY($3::bigint[])
      ORDER BY s.resource,s.document_external_id,s.line_external_id,s.position
    `,[sourceBinding,partyRef,ids]);
    for(const stock of stocks.rows){
      const key=[stock.resource,stock.document_external_id,stock.line_external_id].join(':');
      const list=stockGroups.get(key)||[];list.push(stock);stockGroups.set(key,list);
    }
  }
  const grouped=new Map<string,any[]>();
  for(const item of items){
    const key=String(item.resource)+':'+String(item.document_external_id);const list=grouped.get(key)||[];
    list.push({...item,stocks:stockGroups.get(key+':'+String(item.external_id))||[]});grouped.set(key,list);
  }
  return {records:docs.rows.map((doc:any)=>({...doc,items:grouped.get(String(doc.resource)+':'+String(doc.external_id))||[]})),
    total:Number(count.rows[0]?.total??0),totalsByResource,customerSourceStatus,readAt:count.rows[0]?.read_at??null};
}

/** Save a V1 configuration only after the caller has verified the allowed origin and login. */
export async function configureSepidyarV1Sync(
  client:Sql,
  input:{origin:string;username:string;password:string;resources:unknown},
  env:NodeJS.ProcessEnv=process.env,
){
  if(!isAllowedSepidyarV1Origin(input.origin))throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_ORIGIN_NOT_ALLOWED');
  const origin=input.origin.replace(/\/$/,'');
  if(typeof input.username!=='string'||!input.username.trim()||input.username.length>200||
    typeof input.password!=='string'||!input.password||input.password.length>500)
    throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CREDENTIALS_INVALID');
  const resources=selectedResources(input.resources);
  const encrypted=encryptCredentials({username:input.username,password:input.password},env);
  const sourceBinding=binding(origin,input.username);
  const result=await client.query(`
    INSERT INTO crm.sepidyar_v1_sync_config
      (id,source_binding,origin,resources,encrypted_credentials,enabled,generation,state,lease_token,lease_until,updated_at)
    VALUES(1,$1,$2,$3,$4,true,1,'pending',NULL,NULL,now())
    ON CONFLICT(id) DO UPDATE SET
      source_binding=EXCLUDED.source_binding,origin=EXCLUDED.origin,resources=EXCLUDED.resources,
      encrypted_credentials=EXCLUDED.encrypted_credentials,enabled=true,
      generation=crm.sepidyar_v1_sync_config.generation+1,state='pending',
      lease_token=NULL,lease_until=NULL,updated_at=now()
    RETURNING generation
  `,[sourceBinding,origin,resources,encrypted]);
  return {sourceBinding,generation:Number(result.rows[0]?.generation??1),resources};
}

/** Run one isolated cycle. A source failure marks only that source and preserves its last-good snapshot. */
export async function runSepidyarV1SyncCycle(
  env:NodeJS.ProcessEnv=process.env,
  request:typeof fetch=fetch,
){
  const lease=crypto.randomUUID();
  const config=await transaction(async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:sepidyar_v1_sync_claim',0))");
    const result=await client.query(`
      SELECT source_binding,origin,resources,encrypted_credentials,generation
      FROM crm.sepidyar_v1_sync_config
      WHERE id=1 AND enabled=true AND (lease_until IS NULL OR lease_until<now())
      FOR UPDATE
    `);
    if(result.rows.length!==1)return null;
    const row=result.rows[0];
    const updated=await client.query(`
      UPDATE crm.sepidyar_v1_sync_config SET lease_token=$1,lease_until=now()+interval '10 minutes',
        state='running',last_attempt_at=now(),updated_at=now()
      WHERE id=1 AND enabled=true AND generation=$2
      RETURNING id
    `,[lease,row.generation]);
    if(updated.rowCount!==1)return null;
    return row;
  });
  if(!config)return {claimed:false,resources:[] as Array<{resource:Resource;state:string;rowCount:number|null}>};
  let creds:{username:string;password:string};
  try{creds=decryptCredentials(String(config.encrypted_credentials),env);}
  catch(error){
    await transaction(async client=>{
      await client.query(`
        UPDATE crm.sepidyar_v1_sync_config SET state='authorization_required',
          lease_token=NULL,lease_until=NULL,updated_at=now()
        WHERE id=1 AND lease_token=$1 AND generation=$2
      `,[lease,config.generation]);
    });
    throw error;
  }
  const outcomes:Array<{resource:Resource;state:string;rowCount:number|null}>=[];
  const priority:Record<Resource,number>={customers:0,partyPhones:1,partyAddresses:2,products:3,warehouses:4,itemStocks:5,stockSummary:6,units:7,saleTypes:8,locations:9,currencies:10,quotations:11,invoices:12,returnedInvoices:13};
  const resourcesToRun=selectedResources(config.resources).sort((a,b)=>priority[a]-priority[b]);
  // Reuse one short-lived JWT for the whole cycle; re-authenticate after an auth rejection.
  let sessionToken:string|undefined;
  for(const resource of resourcesToRun){
    try{
      if(!sessionToken)sessionToken=await authenticateSepidyarV1ReadSession({origin:String(config.origin),...creds},request);
      const [snapshot]=await fetchSepidyarV1Resources({origin:String(config.origin),...creds},[resource],request,sessionToken);
      if(!snapshot)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SNAPSHOT_MISSING');
      await transaction(async client=>{
        const ownership=await client.query(`
          SELECT id FROM crm.sepidyar_v1_sync_config
          WHERE id=1 AND generation=$1 AND lease_token=$2 AND enabled=true
          FOR UPDATE
        `,[config.generation,lease]);
        if(ownership.rowCount!==1)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SYNC_LEASE_LOST');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[String(config.source_binding)+':'+resource]);
        // Capture the last committed source state BEFORE replacing it. This is
        // needed for a three-way merge which preserves local CRM edits.
        const previousSnapshot=await client.query('SELECT rows FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 AND resource=$2',[config.source_binding,resource]);
        const previousRows=previousSnapshot.rows[0]?.rows;
        const previousCustomers=resource==='customers'?previousSnapshot:null;
        const changedDocumentParties=changedSepidyarDocumentPartyRefs(resource,previousRows,snapshot.rows);
        // Fingerprint the observed transition, including read time, so A→B→A→B remains four distinct source states.
        const sourceTransitionFingerprint=crypto.createHash('sha256').update(stableSepidyarJson({previous:previousRows??null,current:snapshot.rows,readAt:snapshot.readAt})).digest('hex');
        await client.query(`
          INSERT INTO crm.sepidyar_v1_sync_snapshots
            (source_binding,resource,generation,read_at,row_count,rows)
          VALUES($1,$2,$3,$4,$5,$6::jsonb)
          ON CONFLICT(source_binding,resource) DO UPDATE SET
            generation=EXCLUDED.generation,read_at=EXCLUDED.read_at,
            row_count=EXCLUDED.row_count,rows=EXCLUDED.rows,committed_at=now()
        `,[config.source_binding,resource,config.generation,snapshot.readAt,snapshot.rows.length,JSON.stringify(snapshot.rows)]);
        await client.query(`
          INSERT INTO crm.sepidyar_v1_sync_resource_state
            (source_binding,resource,generation,state,last_attempt_at,last_success_at,last_error_code,last_row_count,updated_at)
          VALUES($1,$2,$3,'ok',now(),now(),NULL,$4,now())
          ON CONFLICT(source_binding,resource) DO UPDATE SET
            generation=EXCLUDED.generation,state='ok',last_attempt_at=now(),last_success_at=now(),
            last_error_code=NULL,last_row_count=EXCLUDED.last_row_count,updated_at=now()
        `,[config.source_binding,resource,config.generation,snapshot.rows.length]);
        if(resource==='products')await persistProducts(client,String(config.source_binding),Number(config.generation),snapshot.readAt,snapshot.rows);
        if(resource==='warehouses')await persistWarehouses(client,String(config.source_binding),Number(config.generation),snapshot.readAt,snapshot.rows);
        if(resource==='stockSummary')await persistStockSummary(client,String(config.source_binding),Number(config.generation),snapshot.readAt,snapshot.rows);
        await persistVerifiedReferenceRows(client,String(config.source_binding),resource,Number(config.generation),snapshot.readAt,snapshot.rows);
        // Product and warehouse removals are deferred until the stock snapshot is
        // committed; this preserves their composite foreign keys during the cycle.
        if(resource!=='products'&&resource!=='warehouses'){
          await reconcileSourceMirrorRows(client,String(config.source_binding),resource,snapshot.rows);
        }
        if(resource==='quotations'||resource==='invoices'||resource==='returnedInvoices'){
          await persistSepidyarSalesDocuments(client,String(config.source_binding),resource,Number(config.generation),snapshot.readAt,snapshot.rows);
          const idKey={quotations:'quotationID',invoices:'invoiceID',returnedInvoices:'returnedInvoiceID'}[resource];
          const presentIds=snapshot.rows.map(row=>positiveId(recordObject(row)[idKey]));
          if(resource==='quotations'){
          // A complete, successful source read no longer contains these
          // quotations. Revoke active delivery and retain only the workflow
          // audit metadata. The sentinel forces a fresh review if they reappear.
          await client.query(`
            WITH missing AS (
              UPDATE crm.sepidyar_v1_proforma_delivery
              SET status='closed_in_sepidar',source_fingerprint='missing_from_source',updated_at=now()
              WHERE source_binding=$1 AND NOT(external_document_id=ANY($2::bigint[]))
                AND source_fingerprint IS DISTINCT FROM 'missing_from_source'
              RETURNING source_binding,external_document_id,contact_id
            )
            INSERT INTO crm.sepidyar_v1_proforma_delivery_events
              (source_binding,external_document_id,contact_id,event_type,actor_name,note)
            SELECT source_binding,external_document_id,contact_id,'source_closed','همگام‌سازی سپیدار','سند در آخرین دریافت کامل از منبع یافت نشد'
            FROM missing
          `,[config.source_binding,presentIds]);
          }
          // Mirror actual source deletion, never delete native CRM documents.
          // Cascading FKs remove only these source document lines and stocks.
          // The snapshot, reconciliation and outbox commit atomically.
          // Soft delete (migration 0021): protected audit history and linked operational
          // records are retained. Documents that reappear in a complete snapshot are restored.
          await client.query(
            'UPDATE crm.sepidyar_v1_sales_documents SET removed_from_source_at=now() WHERE source_binding=$1 AND resource=$2 AND NOT(external_id=ANY($3::bigint[])) AND removed_from_source_at IS NULL',
            [config.source_binding,resource,presentIds]);
          await client.query(
            'UPDATE crm.sepidyar_v1_sales_documents SET removed_from_source_at=NULL WHERE source_binding=$1 AND resource=$2 AND external_id=ANY($3::bigint[]) AND removed_from_source_at IS NOT NULL',
            [config.source_binding,resource,presentIds]);
        }
        if(resource==='customers'){
          const contacts=snapshot.rows.map(normalizeSepidyarParty).filter(row=>row.isCustomer);
          // Keep the existing fail-closed collision guard while preserving every previously
          // imported contact on automatic repeats.
          const plan=await planSepidyarContactSync(client,contacts,String(config.origin),creds.username);
          if(plan.conflict>0)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CUSTOMER_LINK_CONFLICT');
          const previousRows=previousCustomers?.rows[0]?.rows;
          const previousSourceRows=Array.isArray(previousRows)?previousRows.map(normalizeSepidyarParty).filter(row=>row.isCustomer):[];
          await applySepidyarContactSync(client,contacts,String(config.origin),creds.username,plan.digest,{preserveExisting:true,previousSourceRows});
        }
        if(DOCUMENT_ID_KEYS[resource])await publishSepidyarDocumentOwnerEvents(client,String(config.source_binding),resource,Number(config.generation),changedDocumentParties,sourceTransitionFingerprint);
        const snapshotChanged=previousRows!==undefined&&previousRows!==null&&crypto.createHash('sha256').update(stableSepidyarJson(previousRows)).digest('hex')!==crypto.createHash('sha256').update(stableSepidyarJson(snapshot.rows)).digest('hex');
        if(snapshotChanged)await publishSepidyarResourceEvent(client,String(config.source_binding),resource,Number(config.generation),snapshot.readAt,snapshot.rows.length,
          sourceTransitionFingerprint);
      });
      outcomes.push({resource,state:'ok',rowCount:snapshot.rows.length});
    }catch(error){
      const code=error instanceof Error&&/^SEPIDYAR_[A-Z0-9_]+$/.test(error.message)?error.message:'SEPIDYAR_V1_RESOURCE_FAILED';
      if(code==='SEPIDYAR_V1_AUTH_REJECTED'||code==='SEPIDYAR_V1_LOGIN_REJECTED'||code==='SEPIDYAR_V1_TOKEN_MISSING')sessionToken=undefined;
      if(code==='SEPIDYAR_V1_SYNC_LEASE_LOST'){
        outcomes.push({resource,state:'stale',rowCount:null});
        break;
      }
      const recorded=await transaction(async client=>{
        const ownership=await client.query(`
          SELECT id FROM crm.sepidyar_v1_sync_config
          WHERE id=1 AND generation=$1 AND lease_token=$2 AND enabled=true
          FOR UPDATE
        `,[config.generation,lease]);
        if(ownership.rowCount!==1)return false;
        await client.query(`
          INSERT INTO crm.sepidyar_v1_sync_resource_state
            (source_binding,resource,generation,state,last_attempt_at,last_error_code,updated_at)
          VALUES($1,$2,$3,'failed',now(),$4,now())
          ON CONFLICT(source_binding,resource) DO UPDATE SET
            generation=EXCLUDED.generation,state='failed',last_attempt_at=now(),
            last_error_code=EXCLUDED.last_error_code,updated_at=now()
        `,[config.source_binding,resource,config.generation,code]);
        return true;
      });
      if(!recorded){outcomes.push({resource,state:'stale',rowCount:null});break;}
      outcomes.push({resource,state:'failed',rowCount:null});
    }
  }
  // Reconcile product/warehouse deletions only after both source snapshots
  // succeeded. If stockSummary is selected, it must also succeed first so its
  // stale rows are removed before FK-dependent product/warehouse cleanup.
  // Without a stock snapshot, guarded deletes remove only unreferenced rows.
  const productWarehouseSnapshotsSucceeded =
    ['products','warehouses'].every(resource=>
      outcomes.some(outcome=>outcome.resource===resource&&outcome.state==='ok')
    );
  const stockSnapshotReady =
    !resourcesToRun.includes('stockSummary') ||
    outcomes.some(outcome=>outcome.resource==='stockSummary'&&outcome.state==='ok');
  if(productWarehouseSnapshotsSucceeded&&stockSnapshotReady){
    await transaction(async client=>{
      const ownership=await client.query(`
        SELECT id FROM crm.sepidyar_v1_sync_config
        WHERE id=1 AND generation=$1 AND lease_token=$2 AND enabled=true
        FOR UPDATE
      `,[config.generation,lease]);
      if(ownership.rowCount!==1)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SYNC_LEASE_LOST');
      const snapshots=await client.query(`
        SELECT resource,rows,read_at FROM crm.sepidyar_v1_sync_snapshots
        WHERE source_binding=$1 AND generation=$2
          AND resource=ANY($3::text[])
      `,[config.source_binding,config.generation,['products','warehouses']]);
      const byResource=new Map(snapshots.rows.map(row=>[String(row.resource),Array.isArray(row.rows)?row.rows:[]]));
      if(!byResource.has('products')||!byResource.has('warehouses'))
        throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_DEPENDENT_SNAPSHOT_MISSING');
      for(const resource of ['products','warehouses'] as const){
        const sourceRows=byResource.get(resource) as Record<string,unknown>[];
        const removed=await reconcileSourceMirrorRows(client,String(config.source_binding),resource,sourceRows);
        if(removed>0){
          // The earlier snapshot event precedes this deferred FK-safe deletion.
          // Notify again in the very transaction that removes mirror rows so
          // clients cannot remain on the pre-deletion inventory until next sync.
          const snapshot=snapshots.rows.find(row=>row.resource===resource)!;
          await publishSepidyarResourceEvent(client,String(config.source_binding),resource,Number(config.generation),
            new Date(snapshot.read_at).toISOString(),sourceRows.length,`deferred-reconcile:${new Date(snapshot.read_at).toISOString()}:${removed}`);
        }
      }
    });
  }
  await transaction(async client=>{
    const succeeded=outcomes.filter(x=>x.state==='ok').length;
    const failed=outcomes.length-succeeded;
    await client.query(`
      UPDATE crm.sepidyar_v1_sync_config SET
        state=CASE WHEN $3=0 THEN 'ok' WHEN $2=0 THEN 'failed' ELSE 'partial' END,
        last_success_at=CASE WHEN $2>0 THEN now() ELSE last_success_at END,
        lease_token=NULL,lease_until=NULL,updated_at=now()
      WHERE id=1 AND lease_token=$1 AND generation=$4
    `,[lease,succeeded,failed,config.generation]);
  });
  return {claimed:true,resources:outcomes};
}


let workerStarted=false;
export function startSepidyarV1SyncWorker(env:NodeJS.ProcessEnv=process.env){
  if(workerStarted||env.NODE_ENV!=='production'||env.CRM_RUNTIME_BACKEND!=='postgres'||
    env.DATA_BACKEND!=='postgres'||env.CRM_PREVIEW_MODE==='1')return;
  workerStarted=true;
  const tick=async()=>{
    try{
      const result=await runSepidyarV1SyncCycle(env);
      if(result.claimed)process.stdout.write(JSON.stringify({
        event:'SEPIDYAR_V1_SYNC_CYCLE_FINISHED',
        resources:result.resources.map(x=>({resource:x.resource,state:x.state,rowCount:x.rowCount})),
        at:new Date().toISOString()
      })+'\\n');
    }catch(error){
      const code=error instanceof SepidyarV1SyncServiceError?error.code:'SEPIDYAR_V1_SYNC_WORKER_FAILED';
      process.stderr.write(JSON.stringify({event:'SEPIDYAR_V1_SYNC_WORKER_ERROR',code,at:new Date().toISOString()})+'\\n');
    }
    const timer=setTimeout(()=>void tick(),60_000);
    timer.unref();
  };
  void tick();
}
