import crypto from 'node:crypto';
import { transaction } from '../../server/db/connection.ts';
import { fetchSepidyarV1Resources, isAllowedSepidyarV1Origin, type SepidyarV1Credentials, type SepidyarV1Resource } from './sepidyarV1ReadClient.ts';
import { normalizeSepidyarParty } from './sepidyarLoginClient.ts';
import { applySepidyarContactSync, planSepidyarContactSync } from './sepidyarContactSync.ts';

type Sql = { query(sql:string, values?:unknown[]):Promise<{rows:any[];rowCount?:number|null}> };
type Resource = SepidyarV1Resource;
const ALLOWED:readonly Resource[]=['customers','products','stockSummary','warehouses','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'];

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
  const contact=await client.query("SELECT external_id FROM crm.contacts WHERE id=$1 AND source_system='sepidyar_v1'",[contactId]);
  const externalId=contact.rows[0]?.external_id;
  const prefix='sepidyar:'+sourceBinding+':';
  const suffix=typeof externalId==='string'&&externalId.startsWith(prefix)?externalId.slice(prefix.length):'';
  return /^\d{1,10}$/.test(suffix)?suffix:null;
}

/** Reference data is isolated by source binding and, for customer detail, by the resolved party ID. */
export async function readSepidyarV1ReferencePage(client:Sql,input:{
  sourceBinding:string;resource:string;pageSize:number;offset:number;partyRef:string|null;
}){
  const {sourceBinding,resource,pageSize,offset,partyRef}=input;
  const result=await client.query(`
    SELECT external_id,party_ref,is_main,type_code,phone,address,location_ref,zip_code,title,city_title,province_title,
      item_ref,stock_ref,stock_code,stock_title,item_title,item_code,number,parent_ref,read_at
    FROM crm.sepidyar_v1_reference_records
    WHERE source_binding=$1 AND resource=$2 AND ($5::bigint IS NULL OR party_ref=$5::bigint)
    ORDER BY is_main DESC NULLS LAST,external_id LIMIT $3 OFFSET $4
  `,[sourceBinding,resource,pageSize,offset,partyRef]);
  const count=await client.query(
    'SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_reference_records WHERE source_binding=$1 AND resource=$2 AND ($3::bigint IS NULL OR party_ref=$3::bigint)',
    [sourceBinding,resource,partyRef]);
  return {records:result.rows,total:Number(count.rows[0]?.total??0),readAt:count.rows[0]?.read_at??null};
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
  const priority:Record<Resource,number>={customers:0,partyPhones:1,partyAddresses:2,products:3,warehouses:4,itemStocks:5,stockSummary:6,units:7,saleTypes:8,locations:9,currencies:10};
  const resourcesToRun=selectedResources(config.resources).sort((a,b)=>priority[a]-priority[b]);
  for(const resource of resourcesToRun){
    try{
      const [snapshot]=await fetchSepidyarV1Resources({origin:String(config.origin),...creds},[resource],request);
      if(!snapshot)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SNAPSHOT_MISSING');
      await transaction(async client=>{
        const ownership=await client.query(`
          SELECT id FROM crm.sepidyar_v1_sync_config
          WHERE id=1 AND generation=$1 AND lease_token=$2 AND enabled=true
          FOR UPDATE
        `,[config.generation,lease]);
        if(ownership.rowCount!==1)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_SYNC_LEASE_LOST');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[String(config.source_binding)+':'+resource]);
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
        if(resource==='customers'){
          const contacts=snapshot.rows.map(normalizeSepidyarParty).filter(row=>row.isCustomer);
          // Keep the existing fail-closed collision guard while preserving every previously
          // imported contact on automatic repeats.
          const plan=await planSepidyarContactSync(client,contacts,String(config.origin),creds.username);
          if(plan.conflict>0)throw new SepidyarV1SyncServiceError('SEPIDYAR_V1_CUSTOMER_LINK_CONFLICT');
          await applySepidyarContactSync(client,contacts,String(config.origin),creds.username,plan.digest,{preserveExisting:true});
        }
      });
      outcomes.push({resource,state:'ok',rowCount:snapshot.rows.length});
    }catch(error){
      const code=error instanceof Error&&/^SEPIDYAR_[A-Z0-9_]+$/.test(error.message)?error.message:'SEPIDYAR_V1_RESOURCE_FAILED';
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
