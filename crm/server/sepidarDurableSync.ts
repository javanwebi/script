import {createCipheriv,createDecipheriv,randomBytes,randomUUID,createHash} from 'node:crypto';
import {transaction} from '../../server/db/connection.ts';
import {assertAdoptedCrmDatabase,assertCrmRuntimeDatabase} from './postgresConfig.ts';
import {createSepidarSyncWorker,type SepidarSnapshot} from './sepidarSync.ts';
import {readSepidarResourceEnv,sepidarReadSessionBinding,verifySepidarV101Connection,isSepidarV101Resource,SEPIDAR_SELECTION_LIMIT,type SepidarV101Resource} from './sepidarV101Customer.ts';
type Credentials={loginToken:string;apiKey?:string};
type Lease={source_binding:string;resources:SepidarV101Resource[];encrypted_credentials:string;generation:string;lease_token:string};
type SqlClient={query(sql:string,values?:any[]):Promise<{rows:any[];rowCount:number|null}>};

export function sepidarDurableSyncEnabled(env:NodeJS.ProcessEnv) {
  return env.CRM_SEPIDAR_SYNC_ENABLED==='1' && env.CRM_RUNTIME_BACKEND==='postgres' &&
    env.CRM_PREVIEW_MODE!=='1' && /^[a-fA-F0-9]{64}$/.test(env.CRM_SEPIDAR_SYNC_KEY||'');
}
function requireSync(env:NodeJS.ProcessEnv) {
  if(!sepidarDurableSyncEnabled(env))throw new Error('SEPIDAR_SYNC_DISABLED');
  assertCrmRuntimeDatabase(env);
}
function key(env:NodeJS.ProcessEnv) {
  if(!/^[a-fA-F0-9]{64}$/.test(env.CRM_SEPIDAR_SYNC_KEY||''))throw new Error('SEPIDAR_SYNC_KEY_REQUIRED');
  return Buffer.from(env.CRM_SEPIDAR_SYNC_KEY!,'hex');
}
function encrypt(env:NodeJS.ProcessEnv,binding:string,credentials:Credentials) {
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key(env),iv);
  cipher.setAAD(Buffer.from(binding));
  const body=Buffer.concat([cipher.update(JSON.stringify(credentials),'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),body].map(b=>b.toString('base64')).join('.');
}
function decrypt(env:NodeJS.ProcessEnv,binding:string,encrypted:string):Credentials {
  const [iv,tag,body]=encrypted.split('.').map(x=>Buffer.from(x,'base64'));
  const cipher=createDecipheriv('aes-256-gcm',key(env),iv);
  cipher.setAAD(Buffer.from(binding));
  cipher.setAuthTag(tag);
  const value=JSON.parse(Buffer.concat([cipher.update(body),cipher.final()]).toString('utf8'));
  if(typeof value.loginToken!=='string'||(value.apiKey!==undefined&&typeof value.apiKey!=='string'))throw new Error('SEPIDAR_SYNC_CREDENTIALS_INVALID');
  return {loginToken:value.loginToken,apiKey:value.apiKey};
}
async function withStore<T>(env:NodeJS.ProcessEnv,fn:(client:SqlClient)=>Promise<T>) {
  requireSync(env);
  return transaction(async client=>{
    await assertAdoptedCrmDatabase(client,env);
    return fn(client);
  });
}
function selection(value:unknown,env:NodeJS.ProcessEnv):SepidarV101Resource[] {
  if(!Array.isArray(value)||!value.length||value.length>SEPIDAR_SELECTION_LIMIT||
    value.some(x=>!isSepidarV101Resource(x))||new Set(value).size!==value.length||
    (value.includes('customers')&&env.CRM_SEPIDAR_V101_BATCH_READ!=='1'))throw new Error('SEPIDAR_SYNC_SELECTION_INVALID');
  return value;
}

export async function configureSepidarDurableSync(env:NodeJS.ProcessEnv,credentials:Credentials,resources:unknown,request:typeof fetch=fetch) {
  requireSync(env);
  const selected=selection(resources,env);
  const binding=sepidarReadSessionBinding(env);
  // Only persist credentials after documented GET authorization succeeds.
  await verifySepidarV101Connection(env,credentials,request);
  const sealed=encrypt(env,binding,{loginToken:credentials.loginToken,apiKey:credentials.apiKey});
  await withStore(env,async client=>{
    await client.query(`INSERT INTO crm.sepidar_sync_config(id,source_binding,resources,encrypted_credentials,enabled,state)
      VALUES(1,$1,$2,$3,true,'pending')
      ON CONFLICT(id) DO UPDATE SET source_binding=EXCLUDED.source_binding,resources=EXCLUDED.resources,
      encrypted_credentials=EXCLUDED.encrypted_credentials,enabled=true,state='pending',
      generation=crm.sepidar_sync_config.generation+1,lease_token=NULL,lease_until=NULL,updated_at=now()`,
      [binding,selected,sealed]);
  });
}
export async function disableSepidarDurableSync(env:NodeJS.ProcessEnv) {
  await withStore(env,async client=>{
    await client.query(`UPDATE crm.sepidar_sync_config SET enabled=false,encrypted_credentials=NULL,
      generation=generation+1,state='disabled',lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=1`);
  });
}

export async function sepidarDurableSyncStatus(env:NodeJS.ProcessEnv) {
  return withStore(env,async client=>{
    const binding=sepidarReadSessionBinding(env);
    const config=(await client.query('SELECT enabled,state,resources,last_attempt_at,updated_at FROM crm.sepidar_sync_config WHERE id=1 AND source_binding=$1',[binding])).rows[0];
    const resources=(await client.query(`SELECT s.resource,s.read_at,s.committed_at,s.row_count,(s.generation=c.generation) AS current_generation
      FROM crm.sepidar_sync_snapshots s JOIN crm.sepidar_sync_config c ON c.source_binding=s.source_binding
      WHERE c.id=1 AND c.source_binding=$1 AND s.resource=ANY(c.resources) ORDER BY s.resource`,[binding])).rows;
    return {configured:Boolean(config),enabled:config?.enabled===true,state:config?.state??'disabled',selected:config?.resources??[],
      lastAttemptAt:config?.last_attempt_at??null,resources};
  });
}
async function claim(env:NodeJS.ProcessEnv,binding:string):Promise<Lease|undefined> {
  const token=randomUUID();
  return withStore(env,async client=>(await client.query(`UPDATE crm.sepidar_sync_config SET
    lease_token=$2,lease_until=now()+interval '5 minutes',state='running',last_attempt_at=now()
    WHERE id=1 AND enabled AND source_binding=$1 AND state<>'authorization_required'
      AND (lease_until IS NULL OR lease_until<now())
    RETURNING source_binding,resources,encrypted_credentials,generation,lease_token`,[binding,token])).rows[0]);
}
async function commit(env:NodeJS.ProcessEnv,lease:Lease,snapshot:SepidarSnapshot) {
  if(snapshot.sourceBinding!==lease.source_binding||!lease.resources.includes(snapshot.resource))throw new Error('SEPIDAR_SYNC_BINDING_CHANGED');
  await withStore(env,async client=>{
    const row=(await client.query(`SELECT id FROM crm.sepidar_sync_config WHERE id=1 AND enabled
      AND source_binding=$1 AND generation=$2 AND lease_token=$3 AND lease_until>now()
      AND $4=ANY(resources) FOR UPDATE`,[lease.source_binding,lease.generation,lease.lease_token,snapshot.resource])).rows[0];
    if(!row)throw new Error('SEPIDAR_SYNC_LEASE_LOST');
    await client.query(`INSERT INTO crm.sepidar_sync_snapshots(source_binding,resource,generation,read_at,row_count,rows)
      VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT(source_binding,resource) DO UPDATE SET
      generation=EXCLUDED.generation,read_at=EXCLUDED.read_at,committed_at=now(),row_count=EXCLUDED.row_count,rows=EXCLUDED.rows`,
      [snapshot.sourceBinding,snapshot.resource,lease.generation,snapshot.readAt,snapshot.rows.length,JSON.stringify(snapshot.rows)]);
  });
}
async function finish(env:NodeJS.ProcessEnv,lease:Lease,state:string) {
  await withStore(env,async client=>{
    await client.query(`UPDATE crm.sepidar_sync_config SET state=$4,lease_token=NULL,lease_until=NULL,updated_at=now()
      WHERE id=1 AND source_binding=$1 AND generation=$2 AND lease_token=$3`,
      [lease.source_binding,lease.generation,lease.lease_token,state]);
  });
}

export async function runSepidarDurableSyncCycle(env:NodeJS.ProcessEnv,request:typeof fetch=fetch) {
  requireSync(env);
  const binding=sepidarReadSessionBinding(env);
  const lease=await claim(env,binding);
  if(!lease)return 'idle' as const;
  let state:'ok'|'partial'|'failed'|'authorization_required'='failed';
  try {
    let credentials:Credentials;
    try {credentials=decrypt(env,binding,lease.encrypted_credentials);}
    catch {state='authorization_required';return state;}
    const resources=selection(lease.resources,env);
    const worker=createSepidarSyncWorker({connection:async()=>({env,credentials,resources}),
      sink:{commit:snapshot=>commit(env,lease,snapshot)},request});
    state=(await worker.runOnce()).status;
    return state;
  } finally {await finish(env,lease,state);}
}

/** Startup opt-in only. No browser dependency, no overlapping local cycles. */
export function startSepidarDurableSync(baseEnv:NodeJS.ProcessEnv=process.env) {
  if(!sepidarDurableSyncEnabled(baseEnv))return;
  let delay=30_000;
  async function tick() {
    try {
      const result=await runSepidarDurableSyncCycle(readSepidarResourceEnv(baseEnv));
      delay=result==='failed'||result==='partial'?Math.min(delay*2,300_000):30_000;
    } catch {delay=Math.min(delay*2,300_000);}
    const timer=setTimeout(()=>void tick(),delay);timer.unref();
  }
  void tick();
}

/** Bounded, read-only view of the configured source. Never authoritative for order mutations. */
export async function readSepidarOperationalPage(env:NodeJS.ProcessEnv,resource:'prices'|'stock',offset=0,itemId?:string) {
  const pageSize=20;
  const empty=(status:string)=>({status,readAt:null as string|null,sourceRecords:[] as Record<string,unknown>[],hasMore:false,offset});
  if(!Number.isSafeInteger(offset)||offset<0||offset>100000|| (itemId!==undefined&&!/^\d{1,15}$/.test(itemId)))throw new Error('SEPIDAR_PAGE_INVALID');
  if(!sepidarDurableSyncEnabled(env))return empty('disabled');
  return withStore(env,async client=>{
    const binding=sepidarReadSessionBinding(env);
    // Shared row lock prevents config/generation changes and snapshot commits during this page.
    const config=(await client.query(`SELECT enabled,state,resources,generation FROM crm.sepidar_sync_config
      WHERE id=1 AND source_binding=$1 FOR SHARE`,[binding])).rows[0];
    if(!config?.enabled)return empty('disabled');
    if(!config.resources.includes(resource))return empty('not_selected');
    const getSnapshot=async(kind:SepidarV101Resource)=>(await client.query(
      `SELECT read_at::text AS read_at,(read_at>=now()-interval '120 seconds' AND read_at<=now()) AS recent
        FROM crm.sepidar_sync_snapshots WHERE source_binding=$1 AND resource=$2 AND generation=$3`,
      [binding,kind,config.generation])).rows[0];
    const snapshot=await getSnapshot(resource);
    if(!snapshot)return empty('pending');
    const result=await client.query(`SELECT entry AS row FROM crm.sepidar_sync_snapshots s
      CROSS JOIN LATERAL jsonb_array_elements(s.rows) WITH ORDINALITY AS r(entry,position)
      WHERE s.source_binding=$1 AND s.resource=$2 AND s.generation=$3
      AND ($4::text IS NULL OR entry->>'itemId'=$4) ORDER BY position LIMIT $5 OFFSET $6`,
      [binding,resource,config.generation,itemId??null,pageSize+1,offset]);
    const records=result.rows.slice(0,pageSize).map(r=>r.row as Record<string,unknown>);
    // Only display labels from a current-generation, recent and uniquely matching reference.
    const labels=async(kind:'products'|'warehouses',field:'itemId'|'warehouseId')=>{
      const ids=[...new Set(records.map(r=>String(r[field])))];
      if(!ids.length||!config.resources.includes(kind)||!(await getSnapshot(kind))?.recent)return new Map<string,string>();
      const rows=await client.query(`SELECT entry->>$4 AS key,min(entry->>'title') AS title
        FROM crm.sepidar_sync_snapshots s CROSS JOIN LATERAL jsonb_array_elements(s.rows) entry
        WHERE s.source_binding=$1 AND s.resource=$2 AND s.generation=$3
        AND entry->>$4=ANY($5::text[]) GROUP BY entry->>$4 HAVING count(*)=1`,
        [binding,kind,config.generation,field,ids]);
      return new Map<string,string>(rows.rows.map(r=>[r.key,r.title]));
    };
    const products=await labels('products','itemId');
    const warehouses=resource==='stock'?await labels('warehouses','warehouseId'):new Map<string,string>();
    const sourceRecords:Record<string,unknown>[]=records.map(r=>({...r,productLabel:products.get(String(r.itemId))??null,
      ...(resource==='stock'?{warehouseLabel:warehouses.get(String(r.warehouseId))??null}:{})}));
    return {status:snapshot.recent&&config.state==='ok'?'recent':'stale',readAt:String(snapshot.read_at),
      sourceRecords,hasMore:result.rows.length>pageSize,offset};
  });
}

/** Read a bounded page from any selected, persisted source snapshot.
 * This is the CRM-side read model for the resource chooser; it never calls Sepidyar.
 */
export async function readSepidarResourceSnapshotPage(env:NodeJS.ProcessEnv,resource:SepidarV101Resource,offset=0) {
  const pageSize=50;
  const empty=(status:string)=>({status,readAt:null as string|null,total:0,records:[] as Record<string,unknown>[],hasMore:false,offset});
  if(!isSepidarV101Resource(resource)||!Number.isSafeInteger(offset)||offset<0||offset>100000)throw new Error('SEPIDAR_PAGE_INVALID');
  if(!sepidarDurableSyncEnabled(env))return empty('disabled');
  return withStore(env,async client=>{
    const binding=sepidarReadSessionBinding(env);
    const config=(await client.query(`SELECT enabled,state,resources,generation FROM crm.sepidar_sync_config
      WHERE id=1 AND source_binding=$1 FOR SHARE`,[binding])).rows[0];
    if(!config?.enabled)return empty('disabled');
    if(!config.resources.includes(resource))return empty('not_selected');
    const snapshot=(await client.query(`SELECT read_at::text AS read_at,row_count,
      (read_at>=now()-interval '120 seconds' AND read_at<=now()) AS recent
      FROM crm.sepidar_sync_snapshots WHERE source_binding=$1 AND resource=$2 AND generation=$3`,
      [binding,resource,config.generation])).rows[0];
    if(!snapshot)return empty('pending');
    const result=await client.query(`SELECT entry AS row FROM crm.sepidar_sync_snapshots s
      CROSS JOIN LATERAL jsonb_array_elements(s.rows) WITH ORDINALITY AS r(entry,position)
      WHERE s.source_binding=$1 AND s.resource=$2 AND s.generation=$3
      ORDER BY position LIMIT $4 OFFSET $5`,
      [binding,resource,config.generation,pageSize+1,offset]);
    return {status:snapshot.recent&&config.state==='ok'?'recent':'stale',readAt:String(snapshot.read_at),
      total:Number(snapshot.row_count),records:result.rows.slice(0,pageSize).map(row=>row.row as Record<string,unknown>),
      hasMore:result.rows.length>pageSize,offset};
  });
}

/** A confirmed, source-bound link is required before displaying customer financial data.
 * Reconfiguration invalidates approval until the admin confirms the same identity again.
 * Editable CRM accounting codes are never sufficient authorization on their own.
 */
export async function readSepidarCustomerDossier(env:NodeJS.ProcessEnv,contactId:string,offset=0,
  admin=false,approval?:{confirmation:string;actorId:string}) {
  const blank=(status:string)=>({status,readAt:null as string|null,customer:null as Record<string,unknown>|null,
    candidate:null as {title:string;code:string;customerId:string;confirmation:string}|null,
    quotations:{status:'unavailable',readAt:null as string|null,sourceRecords:[] as Record<string,unknown>[],hasMore:false},
    invoices:{status:'unavailable',readAt:null as string|null,sourceRecords:[] as Record<string,unknown>[],hasMore:false},offset});
  if(!contactId||contactId.length>200||!Number.isSafeInteger(offset)||offset<0||offset>100000)throw new Error('SEPIDAR_PAGE_INVALID');
  if(approval&&!admin)throw new Error('SEPIDAR_APPROVAL_FORBIDDEN');
  if(!sepidarDurableSyncEnabled(env))return blank('disabled');
  return withStore(env,async client=>{
    const binding=sepidarReadSessionBinding(env);
    const config=(await client.query(`SELECT enabled,state,resources,generation FROM crm.sepidar_sync_config
      WHERE id=1 AND source_binding=$1 ${approval?'FOR UPDATE':'FOR SHARE'}`,[binding])).rows[0];
    if(!config?.enabled)return blank('disabled');
    if(!config.resources.includes('customers'))return blank('not_selected');
    const metadata=async(resource:string)=>(await client.query(`SELECT read_at::text AS read_at,
      (read_at>=now()-interval '120 seconds' AND read_at<=now()) AS recent FROM crm.sepidar_sync_snapshots
      WHERE source_binding=$1 AND generation=$2 AND resource=$3`,[binding,config.generation,resource])).rows[0];
    const customerMeta=await metadata('customers');
    if(!customerMeta||!customerMeta.recent||config.state!=='ok')return blank('stale');
    const contact=(await client.query(`SELECT id,name,type,accounting_code FROM crm.contacts WHERE id=$1 FOR SHARE`,[contactId])).rows[0];
    if(!contact||!contact.accounting_code)return blank('missing_code');
    const code=String(contact.accounting_code);
    const duplicates=await client.query('SELECT id FROM crm.contacts WHERE accounting_code=$1 LIMIT 2',[code]);
    if(duplicates.rows.length!==1)return blank('conflict');
    const customerRows=await client.query(`SELECT entry AS row FROM crm.sepidar_sync_snapshots s
      CROSS JOIN LATERAL jsonb_array_elements(s.rows) entry
      WHERE s.source_binding=$1 AND s.generation=$2 AND s.resource='customers' AND entry->>'code'=$3 LIMIT 2`,
      [binding,config.generation,code]);
    if(customerRows.rows.length===0)return blank('not_found');
    if(customerRows.rows.length!==1)return blank('conflict');
    const customer=customerRows.rows[0].row;
    const customerId=String(customer.customerId);
    if(!/^\d{1,10}$/.test(customerId)||customer.type!==contact.type)return blank('conflict');
    const identityRows=await client.query(`SELECT 1 FROM crm.sepidar_sync_snapshots s
      CROSS JOIN LATERAL jsonb_array_elements(s.rows) entry
      WHERE s.source_binding=$1 AND s.generation=$2 AND s.resource='customers' AND entry->>'customerId'=$3 LIMIT 2`,
      [binding,config.generation,customerId]);
    if(identityRows.rows.length!==1)return blank('conflict');
    const links=(await client.query(`SELECT contact_id,source_customer_id,accounting_code,generation FROM crm.sepidar_customer_links
      WHERE source_binding=$1 AND (contact_id=$2 OR source_customer_id=$3)`,[binding,contactId,customerId])).rows;
    const same=links.length===1&&links[0].contact_id===contactId&&links[0].source_customer_id===customerId&&links[0].accounting_code===code;
    if(links.length&&!same)return blank('conflict');
    const confirmation=createHash('sha256').update(JSON.stringify([binding,String(config.generation),contactId,contact.name,code,customerId,customer.title,customer.type])).digest('hex');
    if(approval) {
      if(approval.confirmation!==confirmation||!approval.actorId)return blank('confirmation_expired');
      // Serialize approvals with the source config lock. Never reassign an existing link.
      await client.query(`INSERT INTO crm.sepidar_customer_links(source_binding,contact_id,source_customer_id,accounting_code,generation,approved_by)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(source_binding,contact_id) DO UPDATE SET
          generation=EXCLUDED.generation,approved_by=EXCLUDED.approved_by,approved_at=now()
        WHERE crm.sepidar_customer_links.source_customer_id=EXCLUDED.source_customer_id
          AND crm.sepidar_customer_links.accounting_code=EXCLUDED.accounting_code`,
        [binding,contactId,customerId,code,config.generation,approval.actorId]);
    } else if(!same||String(links[0].generation)!==String(config.generation)) {
      return {...blank('confirmation_required'),candidate:admin?{title:String(customer.title),code,customerId,confirmation}:null};
    }
    const documents=async(resource:'proformas'|'invoices')=>{
      const empty=(status:string)=>({status,readAt:null as string|null,sourceRecords:[] as Record<string,unknown>[],hasMore:false});
      if(!config.resources.includes(resource))return empty('not_selected');
      const info=await metadata(resource);
      if(!info?.recent)return empty('stale');
      const result=await client.query(`SELECT entry AS row FROM crm.sepidar_sync_snapshots s
        CROSS JOIN LATERAL jsonb_array_elements(s.rows) entry
        WHERE s.source_binding=$1 AND s.generation=$2 AND s.resource=$3 AND entry->>'customerId'=$4
        ORDER BY entry->>'date' DESC,entry->>'documentId' DESC LIMIT 21 OFFSET $5`,
        [binding,config.generation,resource,customerId,offset]);
      return {status:'recent',readAt:String(info.read_at),sourceRecords:result.rows.slice(0,20).map(({row})=>({
        documentNumber:row.number,date:row.date,currencyId:row.currencyId,amount:row.amount,netAmount:row.netAmount,
      })),hasMore:result.rows.length>20};
    };
    return {...blank('recent'),readAt:String(customerMeta.read_at),
      customer:{code,title:customer.title,remainder:customer.remainder,creditRemainder:customer.creditRemainder},
      quotations:await documents('proformas'),invoices:await documents('invoices')};
  });
}

/** A current source snapshot + exact accounting-code match is mandatory evidence,
 * not a substitute for the CRM's approved price policy, UOM or warehouse reservation. */
export async function checkSepidarSalesEvidence(env:NodeJS.ProcessEnv,codes:readonly string[],resources:readonly ('prices'|'stock')[]) {
  if(!sepidarDurableSyncEnabled(env))return 'disabled';
  return withStore(env,async client=>{
    const binding=sepidarReadSessionBinding(env);
    const config=(await client.query(`SELECT enabled,state,resources,generation FROM crm.sepidar_sync_config
      WHERE id=1 AND source_binding=$1 FOR SHARE`,[binding])).rows[0];
    if(!config?.enabled)return 'disabled';
    if(config.state!=='ok')return 'stale';
    const required=['products',...resources];
    if(required.some(r=>!config.resources.includes(r)))return 'not_selected';
    const fresh=(await client.query(`SELECT resource FROM crm.sepidar_sync_snapshots
      WHERE source_binding=$1 AND generation=$2 AND resource=ANY($3::text[])
        AND read_at>=now()-interval '120 seconds' AND read_at<=now()`,[binding,config.generation,required])).rows;
    if(fresh.length!==new Set(required).size)return 'stale';
    if(!codes.length||codes.length>200||codes.some(c=>!c||c.length>100))return 'missing_mapping';
    const distinct=[...new Set(codes)];
    const items=(await client.query(`SELECT entry->>'code' AS code, min(entry->>'itemId') AS item_id,
      bool_and(entry->>'active'='true') AS active FROM crm.sepidar_sync_snapshots s
      CROSS JOIN LATERAL jsonb_array_elements(s.rows) entry
      WHERE s.source_binding=$1 AND s.generation=$2 AND s.resource='products'
        AND entry->>'code'=ANY($3::text[]) GROUP BY entry->>'code' HAVING count(*)=1`,
      [binding,config.generation,distinct])).rows;
    if(items.length!==distinct.length||items.some(r=>!r.active||!r.item_id)||new Set(items.map(r=>r.item_id)).size!==items.length)return 'missing_mapping';
    const ids=items.map(r=>r.item_id);
    for(const resource of resources){
      const evidence=(await client.query(`SELECT DISTINCT entry->>'itemId' AS item_id FROM crm.sepidar_sync_snapshots s
        CROSS JOIN LATERAL jsonb_array_elements(s.rows) entry
        WHERE s.source_binding=$1 AND s.generation=$2 AND s.resource=$3 AND entry->>'itemId'=ANY($4::text[])
        AND CASE WHEN $3='prices' THEN (entry->>'fee')::numeric>0 ELSE true END`,
        [binding,config.generation,resource,ids])).rows;
      if(evidence.length!==ids.length)return 'missing_evidence';
    }
    return 'recent';
  });
}
